import { and, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { alert } from "~/server/db/schema/alerts";
import { collabRoom } from "~/server/db/schema/collab";
import { pruneRunCache } from "~/server/run-cache";

/** Rooms untouched (no edits, joins or submissions) this long are deleted. */
export const ROOM_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes rooms inactive for 30 days (their members, invites and room
 * submissions go with them; members' own submission rows stay) and their
 * invite alerts, and expired run-cache entries.
 *
 * Nobody should be connected to such a room. If somebody is, the gateway's
 * next snapshot gets a 404 and it closes the room as deleted.
 */
export async function deleteInactiveRooms(now = new Date()) {
    const cutoff = new Date(now.getTime() - ROOM_RETENTION_DAYS * DAY_MS);
    const rooms = await db.transaction(async (tx) => {
        const stale = await tx
            .delete(collabRoom)
            .where(lt(collabRoom.lastActiveAt, cutoff))
            .returning({ id: collabRoom.id });
        const ids = stale.map((r) => r.id);
        if (ids.length > 0) {
            await tx
                .update(alert)
                .set({ deletedAt: now })
                .where(
                    and(
                        isNull(alert.deletedAt),
                        sql`${alert.metadata}->>'kind' = 'room-invite'`,
                        inArray(sql<string>`${alert.metadata}->>'roomId'`, ids),
                    ),
                );
        }
        return ids.length;
    });
    await pruneRunCache();
    return { rooms };
}

/** Last time this server instance ran the cleanup opportunistically. */
let lastOpportunisticRun = 0;
const OPPORTUNISTIC_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Runs the cleanup at most once an hour per server instance, e.g. when a
 * room is created, so it happens even without the daily job.
 */
export async function maybeDeleteInactiveRooms() {
    const now = Date.now();
    if (now - lastOpportunisticRun < OPPORTUNISTIC_INTERVAL_MS) return;
    lastOpportunisticRun = now;
    try {
        await deleteInactiveRooms(new Date(now));
    } catch (error) {
        console.error("Room cleanup failed", error);
    }
}
