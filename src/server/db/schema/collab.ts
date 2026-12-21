import { customType, index, primaryKey } from "drizzle-orm/pg-core";
import { randomUUID } from "crypto";
import { RULESETS, type RoomRules } from "~/lib/collab/rulesets";
import createTable, { cascadeFk } from "./createTable";
import { user } from "./auth";
import type { Judge0Result } from "~/lib/problems/execute/judge0-result";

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
        /**
         * The secret in the room's join link (`?join=`), which lets anyone
         * signed in join without an invite. Null while the link is off.
         */
        joinCode: d.text(),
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

/**
 * One submission made in a room (by the host, under the usual rules): the
 * verdict every member is shown. Each credited member also gets an ordinary
 * `submission` row pointing here, so progress and leaderboards are unchanged.
 */
export const collabSubmission = createTable(
    "collab_submission",
    (d) => ({
        id: d.text().primaryKey().$defaultFn(randomUUID),
        roomId: d.text().notNull(),
        problemId: d.integer().notNull(),
        submittedById: d.text().notNull(),
        languageId: d.text().notNull(),
        accepted: d.boolean().notNull(),
        /** Judge0's status, e.g. { id: 3, description: "Accepted" }. */
        status: d
            .jsonb()
            .$type<{ id: number; description: string }>()
            .notNull(),
        compileOutput: d.text(),
        createdAt: d.timestamp().notNull().defaultNow(),
    }),
    (t) => [
        index("collab_submission_room_idx").on(t.roomId, t.createdAt),
        cascadeFk("collab_submission_room_id_fk", t.roomId, collabRoom.id),
        cascadeFk(
            "collab_submission_submitted_by_fk",
            t.submittedById,
            user.id,
        ),
    ],
);

export type CollabSubmission = typeof collabSubmission.$inferSelect;

/**
 * Results of recent runs in rooms that share runs, so a teammate running the
 * same code on the same input gets the result without another trip to the
 * judge. Entries last two minutes. Created UNLOGGED (see the migration):
 * losing it in a crash costs nothing.
 */
export const runCache = createTable(
    "run_cache",
    (d) => ({
        /** sha256 of the room, language, code and input (run-cache.ts). */
        key: d.text().primaryKey(),
        result: d.jsonb().$type<Judge0Result>().notNull(),
        expiresAt: d.timestamp().notNull(),
    }),
    (t) => [index("run_cache_expires_at_idx").on(t.expiresAt)],
);
