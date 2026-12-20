import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/pg-core";
import { randomUUID } from "crypto";
import createTable, { cascadeFk } from "./createTable";
import { user } from "./auth";

export const FRIENDSHIP_STATUSES = ["pending", "accepted", "declined"] as const;
export type FriendshipStatus = (typeof FRIENDSHIP_STATUSES)[number];

/**
 * A friend request between two users, and (once accepted) their friendship.
 * At most one row per pair, whichever way round: requesting someone who
 * declined you reuses it (src/server/friends.ts).
 */
export const friendship = createTable(
    "friendship",
    (d) => ({
        id: d.text().primaryKey().$defaultFn(randomUUID),
        requesterId: d.text().notNull(),
        addresseeId: d.text().notNull(),
        status: d
            .text({ enum: FRIENDSHIP_STATUSES })
            .notNull()
            .default("pending"),
        /** When the current request was sent (also for rate limits). */
        requestedAt: d.timestamp().notNull().defaultNow(),
        /** When the addressee accepted or declined it. */
        respondedAt: d.timestamp(),
    }),
    (t) => [
        uniqueIndex("friendship_pair_unique").on(
            sql`least(${t.requesterId}, ${t.addresseeId})`,
            sql`greatest(${t.requesterId}, ${t.addresseeId})`,
        ),
        index("friendship_addressee_idx").on(t.addresseeId, t.status),
        index("friendship_requester_idx").on(t.requesterId, t.requestedAt),
        check("friendship_not_self", sql`${t.requesterId} <> ${t.addresseeId}`),
        cascadeFk("friendship_requester_id_fk", t.requesterId, user.id),
        cascadeFk("friendship_addressee_id_fk", t.addresseeId, user.id),
    ],
);

export type Friendship = typeof friendship.$inferSelect;
