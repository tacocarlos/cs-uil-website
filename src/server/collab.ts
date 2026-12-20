import { TRPCError } from "@trpc/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { alert } from "~/server/db/schema/alerts";
import {
    collabMember,
    collabRoom,
    type CollabRoom,
} from "~/server/db/schema/collab";
import { permissions } from "~/lib/collab/rulesets";

/**
 * The room, if `userId` is a member. Otherwise NOT_FOUND, whether or not
 * the room exists, so non-members can't probe for room ids.
 */
export async function requireMember(
    roomId: string,
    userId: string,
): Promise<CollabRoom> {
    const [row] = await db
        .select({ room: collabRoom })
        .from(collabRoom)
        .innerJoin(
            collabMember,
            and(
                eq(collabMember.roomId, collabRoom.id),
                eq(collabMember.userId, userId),
            ),
        )
        .where(eq(collabRoom.id, roomId))
        .limit(1);
    if (!row) throw roomNotFound();
    return row.room;
}

export function roomNotFound() {
    return new TRPCError({
        code: "NOT_FOUND",
        message: "That room doesn't exist, or you're not in it.",
    });
}

/** What `userId` may do in `room` right now. */
export function permissionsIn(room: CollabRoom, userId: string) {
    return permissions(room.rules, room.currentHostId === userId);
}

/** Throws FORBIDDEN unless `allowed`. */
export function ensureAllowed(allowed: boolean, message: string) {
    if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message });
}

/**
 * Hides a user's invite alerts for a room (after they respond, or the invite
 * is revoked), or every user's when `userId` is omitted.
 */
export async function hideInviteAlerts(roomId: string, userId?: string) {
    await db
        .update(alert)
        .set({ deletedAt: new Date() })
        .where(
            and(
                userId === undefined ? undefined : eq(alert.userId, userId),
                isNull(alert.deletedAt),
                sql`${alert.metadata}->>'kind' = 'room-invite'`,
                sql`${alert.metadata}->>'roomId' = ${roomId}`,
            ),
        );
}
