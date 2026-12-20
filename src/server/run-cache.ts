import { createHash } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "~/server/db";
import { runCache } from "~/server/db/schema/collab";
import {
    isJudge0Failure,
    type Judge0Result,
} from "~/lib/problems/execute/judge0-result";

/** How long a run's result is shared with teammates. */
export const RUN_CACHE_TTL_MS = 2 * 60 * 1000;

/**
 * The cache key for a run in a room. It covers the code and input, so only
 * someone with exactly the same code and input gets the result, and the
 * room, so results never cross between rooms.
 */
export function runCacheKey(run: {
    roomId: string;
    languageId: string;
    code: string;
    input: string;
}): string {
    return createHash("sha256")
        .update([run.roomId, run.languageId, run.code, run.input].join("\0"))
        .digest("hex");
}

/** A result cached in the last two minutes, if any. */
export async function cachedRun(key: string): Promise<Judge0Result | null> {
    const [row] = await db
        .select({ result: runCache.result })
        .from(runCache)
        .where(and(eq(runCache.key, key), gt(runCache.expiresAt, new Date())))
        .limit(1);
    return row?.result ?? null;
}

/**
 * Remembers a run's result, unless the judge itself failed (that's worth
 * retrying, not sharing).
 */
export async function cacheRun(key: string, result: Judge0Result) {
    if (isJudge0Failure(result)) return;
    const expiresAt = new Date(Date.now() + RUN_CACHE_TTL_MS);
    await db
        .insert(runCache)
        .values({ key, result, expiresAt })
        .onConflictDoUpdate({
            target: runCache.key,
            set: { result, expiresAt },
        });
}

/** Deletes expired entries (from the retention job). */
export async function pruneRunCache() {
    await db.delete(runCache).where(lt(runCache.expiresAt, new Date()));
}
