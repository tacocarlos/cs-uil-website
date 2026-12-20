import { or, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { user } from "~/server/db/schema/auth";

/**
 * The account with exactly this username or email (case-insensitive; a
 * leading "@" is ignored), or undefined. Exact matches only, so nobody can
 * browse or search other users this way.
 */
export async function findUserByIdentifier(identifier: string) {
    const exact = identifier.trim().replace(/^@/, "").toLowerCase();
    if (!exact) return undefined;
    const [found] = await db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(
            or(
                sql`lower(${user.email}) = ${exact}`,
                sql`lower(${user.username}) = ${exact}`,
            ),
        )
        .limit(1);
    return found;
}
