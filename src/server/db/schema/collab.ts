import { customType, index, primaryKey } from "drizzle-orm/pg-core";
import { randomUUID } from "crypto";
import { RULESETS, type RoomRules } from "~/lib/collab/rulesets";
import createTable, { cascadeFk } from "./createTable";
import { user } from "./auth";

/** Raw bytes (Postgres `bytea`), for encoded Yjs documents. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
    dataType: () => "bytea",
});

/**
 * A collaborative room: teammates editing one shared document for a
 * problem (or the sandbox, without one), under a ruleset
 * (src/lib/collab/rulesets.ts).
 */
export const collabRoom = createTable(
    "collab_room",
    (d) => ({
        id: d.text().primaryKey().$defaultFn(randomUUID),
        /** Shown in invites and room lists, e.g. the problem's name. */
        name: d.text().notNull(),
        ruleset: d.text({ enum: RULESETS }).notNull(),
        rules: d.jsonb().$type<RoomRules>().notNull(),
        /** The problem being solved; null in a sandbox room. */
        problemId: d.integer(),
        /** Who created the room. Always gets host control back on rejoining. */
        hostId: d.text().notNull(),
        /**
         * Who has host control now: the host, or a member standing in while
         * the host is away (set by the collab gateway). No foreign key:
         * the gateway resets it, and the room shouldn't vanish with them.
         */
        currentHostId: d.text().notNull(),
        /** The latest snapshot of the shared document (Yjs update). */
        state: bytea(),
        stateUpdatedAt: d.timestamp(),
        /** Rooms inactive for 30 days are deleted. */
        lastActiveAt: d.timestamp().notNull().defaultNow(),
        createdAt: d.timestamp().notNull().defaultNow(),
    }),
    (t) => [
        index("collab_room_host_idx").on(t.hostId),
        index("collab_room_last_active_idx").on(t.lastActiveAt),
        cascadeFk("collab_room_host_id_fk", t.hostId, user.id),
    ],
);

export type CollabRoom = typeof collabRoom.$inferSelect;

/** Someone in a room: the host, or an invitee who accepted. */
export const collabMember = createTable(
    "collab_member",
    (d) => ({
        roomId: d.text().notNull(),
        userId: d.text().notNull(),
        joinedAt: d.timestamp().notNull().defaultNow(),
        /** Connected to the room right now (reported by the gateway). */
        connected: d.boolean().notNull().default(false),
        lastSeenAt: d.timestamp(),
    }),
    (t) => [
        primaryKey({ columns: [t.roomId, t.userId] }),
        index("collab_member_user_idx").on(t.userId),
        cascadeFk("collab_member_room_id_fk", t.roomId, collabRoom.id),
        cascadeFk("collab_member_user_id_fk", t.userId, user.id),
    ],
);

export const INVITE_STATUSES = [
    "pending",
    "accepted",
    "declined",
    "revoked",
] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

/**
 * An invitation to a room: the permission to join it. One per room and
 * invitee; inviting again, or restoring a revoked invite, reuses it.
 */
export const collabInvite = createTable(
    "collab_invite",
    (d) => ({
        roomId: d.text().notNull(),
        userId: d.text().notNull(),
        invitedBy: d.text().notNull(),
        status: d.text({ enum: INVITE_STATUSES }).notNull().default("pending"),
        createdAt: d.timestamp().notNull().defaultNow(),
        updatedAt: d
            .timestamp()
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    }),
    (t) => [
        primaryKey({ columns: [t.roomId, t.userId] }),
        index("collab_invite_user_idx").on(t.userId),
        index("collab_invite_invited_by_idx").on(t.invitedBy, t.updatedAt),
        cascadeFk("collab_invite_room_id_fk", t.roomId, collabRoom.id),
        cascadeFk("collab_invite_user_id_fk", t.userId, user.id),
        cascadeFk("collab_invite_invited_by_fk", t.invitedBy, user.id),
    ],
);

export type CollabInvite = typeof collabInvite.$inferSelect;
