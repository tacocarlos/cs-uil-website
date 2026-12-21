import z from "zod";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { env } from "~/env";
import { db } from "~/server/db";
import { user } from "~/server/db/schema/auth";
import {
    collabInvite,
    collabMember,
    collabRoom,
    type CollabRoom,
} from "~/server/db/schema/collab";
import { PRESETS, customRulesSchema } from "~/lib/collab/rulesets";
import { signGatewayToken } from "~/lib/lsp/token";
import { getProblemById } from "~/lib/api/lunaghs";
import { sendAlert } from "~/server/alerts";
import { after } from "next/server";
import { kickFromRoom } from "~/server/collab-gateway";
import { maybeDeleteInactiveRooms } from "~/server/collab-retention";
import { findUserByIdentifier } from "~/server/users";
import { areFriends } from "~/server/friends";
import {
    decideLinkJoin,
    newJoinCode,
    sameJoinCode,
} from "~/server/collab-links";
import {
    getRoomSubmission,
    listRoomSubmissions,
    submitInRoom,
} from "~/server/collab-submit";
import {
    ensureAllowed,
    hideInviteAlerts,
    permissionsIn,
    requireMember,
} from "~/server/collab";

/** Rooms one user may create per hour. */
const ROOMS_PER_HOUR = 10;
/** Invites one user may send per hour, across rooms. */
const INVITES_PER_HOUR = 20;

const roomInput = z.object({ roomId: z.string().min(1) });
const memberInput = roomInput.extend({ userId: z.string().min(1) });

function hourAgo() {
    return new Date(Date.now() - 60 * 60 * 1000);
}

async function memberCount(roomId: string) {
    const [row] = await db
        .select({ count: count() })
        .from(collabMember)
        .where(eq(collabMember.roomId, roomId));
    return row?.count ?? 0;
}

/** Sends (or re-sends) the invite alert for `room` to `userId`. */
async function alertInvite(
    room: CollabRoom,
    userId: string,
    inviter: { id: string; name: string },
) {
    await sendAlert([userId], {
        content: `${inviter.name} invited you to a collaborative room: ${room.name}`,
        redirectUrl: `/rooms/${room.id}`,
        metadata: {
            kind: "room-invite",
            roomId: room.id,
            invitedBy: inviter.id,
        },
    });
}

/** `userId`'s name, if they're `me`'s friend. */
async function friendById(me: string, userId: string) {
    if (!(await areFriends(me, userId))) return undefined;
    const [found] = await db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(eq(user.id, userId));
    return found;
}

/**
 * What opening `roomId`'s join link with `code` would do for `userId`, and
 * the room. Wrong codes look the same as missing rooms.
 */
async function linkJoinState(roomId: string, code: string, userId: string) {
    const [room] = await db
        .select()
        .from(collabRoom)
        .where(eq(collabRoom.id, roomId));
    if (!room) return { outcome: "invalid" as const, room: undefined };

    const [[member], [invite], members] = await Promise.all([
        db
            .select({ userId: collabMember.userId })
            .from(collabMember)
            .where(
                and(
                    eq(collabMember.roomId, roomId),
                    eq(collabMember.userId, userId),
                ),
            ),
        db
            .select({ status: collabInvite.status })
            .from(collabInvite)
            .where(
                and(
                    eq(collabInvite.roomId, roomId),
                    eq(collabInvite.userId, userId),
                ),
            ),
        memberCount(roomId),
    ]);
    const outcome = decideLinkJoin({
        rules: room.rules,
        codeMatches: sameJoinCode(room.joinCode, code),
        isMember: !!member,
        inviteStatus: invite?.status,
        memberCount: members,
    });
    return { outcome, room: outcome === "invalid" ? undefined : room };
}

const linkInput = roomInput.extend({ code: z.string().min(1).max(64) });

/** Hosts remove others (Leave is for themselves), never the room's creator. */
function ensureRemovable(room: CollabRoom, callerId: string, targetId: string) {
    if (targetId === callerId) {
        throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Use Leave to leave the room.",
        });
    }
    ensureAllowed(
        targetId !== room.hostId,
        "The room's creator can't be removed.",
    );
}

// Collaborative rooms. Any signed-in user can start one and invite others;
// everything about a room is limited to its members. Invites go out as
// alerts (src/server/alerts.ts) and are the permission to join.
export const collabRouter = createTRPCRouter({
    /** Starts a room with the caller as host. */
    create: protectedProcedure
        .input(
            z.discriminatedUnion("ruleset", [
                z.object({
                    ruleset: z.literal("practice"),
                    problemId: z.number().int().optional(),
                }),
                z.object({
                    ruleset: z.literal("custom"),
                    rules: customRulesSchema,
                    problemId: z.number().int().optional(),
                }),
            ]),
        )
        .mutation(async ({ ctx, input }) => {
            const [recent] = await db
                .select({ count: count() })
                .from(collabRoom)
                .where(
                    and(
                        eq(collabRoom.hostId, ctx.user.id),
                        gt(collabRoom.createdAt, hourAgo()),
                    ),
                );
            if ((recent?.count ?? 0) >= ROOMS_PER_HOUR) {
                throw new TRPCError({
                    code: "TOO_MANY_REQUESTS",
                    message: "You've started a lot of rooms. Try again later.",
                });
            }

            let name = "Sandbox";
            if (input.problemId !== undefined) {
                const problem = await getProblemById(input.problemId);
                if (!problem) {
                    throw new TRPCError({
                        code: "NOT_FOUND",
                        message: "No such problem.",
                    });
                }
                name = problem.name;
            }

            // Old rooms are cleaned up daily, and now and then here too,
            // once the response is sent.
            try {
                after(maybeDeleteInactiveRooms);
            } catch {
                // Called outside a request (scripts, tests).
                void maybeDeleteInactiveRooms();
            }

            return db.transaction(async (tx) => {
                const [room] = await tx
                    .insert(collabRoom)
                    .values({
                        name,
                        ruleset: input.ruleset,
                        rules:
                            input.ruleset === "custom"
                                ? input.rules
                                : PRESETS.practice,
                        problemId: input.problemId ?? null,
                        hostId: ctx.user.id,
                        currentHostId: ctx.user.id,
                    })
                    .returning({ id: collabRoom.id });
                await tx
                    .insert(collabMember)
                    .values({ roomId: room!.id, userId: ctx.user.id });
                return room!;
            });
        }),

    /** Rooms the caller is in, most recently active first. */
    listMine: protectedProcedure.query(({ ctx }) =>
        db
            .select({
                id: collabRoom.id,
                name: collabRoom.name,
                ruleset: collabRoom.ruleset,
                problemId: collabRoom.problemId,
                isHost: sql<boolean>`${collabRoom.hostId} = ${ctx.user.id}`,
                lastActiveAt: collabRoom.lastActiveAt,
                memberCount: sql<number>`(select count(*)::int from ${collabMember} m where m."roomId" = ${collabRoom.id})`,
            })
            .from(collabRoom)
            .innerJoin(
                collabMember,
                and(
                    eq(collabMember.roomId, collabRoom.id),
                    eq(collabMember.userId, ctx.user.id),
                ),
            )
            .orderBy(desc(collabRoom.lastActiveAt)),
    ),

    /**
     * A room's details, members, and what the caller may do. The host also
     * sees every invite, including revoked ones (to restore).
     */
    get: protectedProcedure.input(roomInput).query(async ({ ctx, input }) => {
        const room = await requireMember(input.roomId, ctx.user.id);
        const can = permissionsIn(room, ctx.user.id);

        const members = await db
            .select({
                userId: user.id,
                name: user.name,
                image: user.image,
                connected: collabMember.connected,
                joinedAt: collabMember.joinedAt,
            })
            .from(collabMember)
            .innerJoin(user, eq(collabMember.userId, user.id))
            .where(eq(collabMember.roomId, room.id))
            .orderBy(collabMember.joinedAt);

        const invites = can.manageMembers
            ? await db
                  .select({
                      userId: user.id,
                      name: user.name,
                      status: collabInvite.status,
                      updatedAt: collabInvite.updatedAt,
                  })
                  .from(collabInvite)
                  .innerJoin(user, eq(collabInvite.userId, user.id))
                  .where(
                      and(
                          eq(collabInvite.roomId, room.id),
                          inArray(collabInvite.status, ["pending", "revoked"]),
                      ),
                  )
                  .orderBy(desc(collabInvite.updatedAt))
            : [];

        return {
            id: room.id,
            name: room.name,
            ruleset: room.ruleset,
            // Rooms from before a rule existed get its default.
            rules: { ...room.rules, saveCopy: room.rules.saveCopy !== false },
            problemId: room.problemId,
            hostId: room.hostId,
            currentHostId: room.currentHostId,
            members,
            invites,
            /** For sharing the join link; null when off or not allowed. */
            joinCode:
                can.invite && room.rules.join === "invited"
                    ? room.joinCode
                    : null,
            permissions: can,
        };
    }),

    /**
     * The caller's pending invite to a room they aren't in yet, so the room
     * page can offer to accept it. Null without one.
     */
    invitation: protectedProcedure
        .input(roomInput)
        .query(async ({ ctx, input }) => {
            const [row] = await db
                .select({ roomName: collabRoom.name, inviterName: user.name })
                .from(collabInvite)
                .innerJoin(collabRoom, eq(collabRoom.id, collabInvite.roomId))
                .innerJoin(user, eq(user.id, collabInvite.invitedBy))
                .where(
                    and(
                        eq(collabInvite.roomId, input.roomId),
                        eq(collabInvite.userId, ctx.user.id),
                        eq(collabInvite.status, "pending"),
                    ),
                );
            return row ?? null;
        }),

    /**
     * Invites a friend, or anyone by their exact username or email. There's
     * no search, so students can't browse other users; the result only
     * reveals the name of the account they already named.
     */
    invite: protectedProcedure
        .input(
            z.union([
                roomInput.extend({
                    identifier: z.string().trim().min(1).max(320),
                }),
                // A friend, picked from the caller's friends list.
                roomInput.extend({ userId: z.string().min(1) }),
            ]),
        )
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            const can = permissionsIn(room, ctx.user.id);
            ensureAllowed(can.invite, "Only the host can invite people.");

            const invitee =
                "identifier" in input
                    ? await findUserByIdentifier(input.identifier)
                    : await friendById(ctx.user.id, input.userId);
            if (!invitee) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "No account has that username or email.",
                });
            }
            if (invitee.id === ctx.user.id) {
                throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "You're already in the room.",
                });
            }

            const [existingMember] = await db
                .select({ userId: collabMember.userId })
                .from(collabMember)
                .where(
                    and(
                        eq(collabMember.roomId, room.id),
                        eq(collabMember.userId, invitee.id),
                    ),
                );
            if (existingMember) {
                throw new TRPCError({
                    code: "CONFLICT",
                    message: `${invitee.name} is already in the room.`,
                });
            }
            if ((await memberCount(room.id)) >= room.rules.maxParticipants) {
                throw new TRPCError({
                    code: "CONFLICT",
                    message: "The room is full.",
                });
            }

            const [existing] = await db
                .select({ status: collabInvite.status })
                .from(collabInvite)
                .where(
                    and(
                        eq(collabInvite.roomId, room.id),
                        eq(collabInvite.userId, invitee.id),
                    ),
                );
            // Already invited: don't alert them again.
            if (existing?.status === "pending") {
                return {
                    name: invitee.name,
                    status: "already-invited" as const,
                };
            }
            // Members can't undo the host's decision.
            ensureAllowed(
                existing?.status !== "revoked" || can.manageMembers,
                "The host revoked this person's invite.",
            );

            const [sent] = await db
                .select({ count: count() })
                .from(collabInvite)
                .where(
                    and(
                        eq(collabInvite.invitedBy, ctx.user.id),
                        gt(collabInvite.updatedAt, hourAgo()),
                    ),
                );
            if ((sent?.count ?? 0) >= INVITES_PER_HOUR) {
                throw new TRPCError({
                    code: "TOO_MANY_REQUESTS",
                    message: "You've sent a lot of invites. Try again later.",
                });
            }

            await db
                .insert(collabInvite)
                .values({
                    roomId: room.id,
                    userId: invitee.id,
                    invitedBy: ctx.user.id,
                })
                .onConflictDoUpdate({
                    target: [collabInvite.roomId, collabInvite.userId],
                    set: {
                        status: "pending",
                        invitedBy: ctx.user.id,
                        updatedAt: new Date(),
                    },
                });
            await alertInvite(room, invitee.id, ctx.user);
            return { name: invitee.name, status: "invited" as const };
        }),

    /** The caller's pending invites, newest first. */
    pendingInvites: protectedProcedure.query(({ ctx }) =>
        db
            .select({
                roomId: collabRoom.id,
                roomName: collabRoom.name,
                inviterName: user.name,
                invitedAt: collabInvite.updatedAt,
            })
            .from(collabInvite)
            .innerJoin(collabRoom, eq(collabRoom.id, collabInvite.roomId))
            .innerJoin(user, eq(user.id, collabInvite.invitedBy))
            .where(
                and(
                    eq(collabInvite.userId, ctx.user.id),
                    eq(collabInvite.status, "pending"),
                ),
            )
            .orderBy(desc(collabInvite.updatedAt)),
    ),

    /**
     * Turns the room's join link on (or returns the current one), gives it
     * a new code so old copies stop working, or turns it off. Anyone who
     * may invite can get the link; only the host can reset or disable it.
     */
    joinLink: protectedProcedure
        .input(
            roomInput.extend({
                action: z.enum(["create", "reset", "disable"]),
            }),
        )
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            const can = permissionsIn(room, ctx.user.id);
            ensureAllowed(
                room.rules.join === "invited",
                "This room is only for its contest team.",
            );
            ensureAllowed(can.invite, "Only the host can invite people.");
            if (input.action === "create" && room.joinCode) {
                return { code: room.joinCode };
            }
            if (input.action !== "create") {
                ensureAllowed(
                    can.manageMembers,
                    "Only the host can change the join link.",
                );
            }
            const code = input.action === "disable" ? null : newJoinCode();
            await db
                .update(collabRoom)
                .set({ joinCode: code })
                .where(eq(collabRoom.id, room.id));
            return { code };
        }),

    /**
     * What a join link leads to, so the page can ask before joining. Null
     * for a wrong or reset code, or a missing room.
     */
    joinLinkInfo: protectedProcedure
        .input(linkInput)
        .query(async ({ ctx, input }) => {
            const { outcome, room } = await linkJoinState(
                input.roomId,
                input.code,
                ctx.user.id,
            );
            if (!room) return null;
            const [host] = await db
                .select({ name: user.name })
                .from(user)
                .where(eq(user.id, room.hostId));
            return {
                outcome,
                roomName: room.name,
                hostName: host?.name ?? "Someone",
            };
        }),

    /** Joins a room through its join link. */
    joinByLink: protectedProcedure
        .input(linkInput)
        .mutation(async ({ ctx, input }) => {
            const { outcome, room } = await linkJoinState(
                input.roomId,
                input.code,
                ctx.user.id,
            );
            if (!room) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "This join link no longer works.",
                });
            }
            ensureAllowed(
                outcome !== "removed",
                "The host removed you from this room.",
            );
            if (outcome === "full") {
                throw new TRPCError({
                    code: "CONFLICT",
                    message: "The room is full.",
                });
            }
            if (outcome === "join") {
                await db.transaction(async (tx) => {
                    await tx
                        .insert(collabMember)
                        .values({ roomId: room.id, userId: ctx.user.id })
                        .onConflictDoNothing();
                    // An open invite is answered too.
                    await tx
                        .update(collabInvite)
                        .set({ status: "accepted" })
                        .where(
                            and(
                                eq(collabInvite.roomId, room.id),
                                eq(collabInvite.userId, ctx.user.id),
                                eq(collabInvite.status, "pending"),
                            ),
                        );
                });
                await hideInviteAlerts(room.id, ctx.user.id);
            }
            return { roomId: room.id };
        }),

    /** Accepts or declines the caller's pending invite to a room. */
    respondToInvite: protectedProcedure
        .input(roomInput.extend({ accept: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const [row] = await db
                .select({ room: collabRoom })
                .from(collabInvite)
                .innerJoin(collabRoom, eq(collabInvite.roomId, collabRoom.id))
                .where(
                    and(
                        eq(collabInvite.roomId, input.roomId),
                        eq(collabInvite.userId, ctx.user.id),
                        eq(collabInvite.status, "pending"),
                    ),
                );
            if (!row) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "That invite is no longer available.",
                });
            }
            if (
                input.accept &&
                (await memberCount(row.room.id)) >=
                    row.room.rules.maxParticipants
            ) {
                throw new TRPCError({
                    code: "CONFLICT",
                    message: "The room is full.",
                });
            }

            await db.transaction(async (tx) => {
                await tx
                    .update(collabInvite)
                    .set({ status: input.accept ? "accepted" : "declined" })
                    .where(
                        and(
                            eq(collabInvite.roomId, row.room.id),
                            eq(collabInvite.userId, ctx.user.id),
                        ),
                    );
                if (input.accept) {
                    await tx
                        .insert(collabMember)
                        .values({ roomId: row.room.id, userId: ctx.user.id })
                        .onConflictDoNothing();
                }
            });
            await hideInviteAlerts(row.room.id, ctx.user.id);
            return { roomId: row.room.id };
        }),

    /** Withdraws a pending invite (host only). Can be undone. */
    revokeInvite: protectedProcedure
        .input(memberInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            ensureAllowed(
                permissionsIn(room, ctx.user.id).manageMembers,
                "Only the host can revoke invites.",
            );
            const [revoked] = await db
                .update(collabInvite)
                .set({ status: "revoked" })
                .where(
                    and(
                        eq(collabInvite.roomId, room.id),
                        eq(collabInvite.userId, input.userId),
                        eq(collabInvite.status, "pending"),
                    ),
                )
                .returning({ userId: collabInvite.userId });
            if (!revoked) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "No pending invite for that person.",
                });
            }
            await hideInviteAlerts(room.id, input.userId);
        }),

    /** Undoes a revocation (host only): the invite is pending again, with a fresh alert. */
    restoreInvite: protectedProcedure
        .input(memberInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            ensureAllowed(
                permissionsIn(room, ctx.user.id).manageMembers,
                "Only the host can restore invites.",
            );
            const [restored] = await db
                .update(collabInvite)
                .set({ status: "pending", invitedBy: ctx.user.id })
                .where(
                    and(
                        eq(collabInvite.roomId, room.id),
                        eq(collabInvite.userId, input.userId),
                        eq(collabInvite.status, "revoked"),
                    ),
                )
                .returning({ userId: collabInvite.userId });
            if (!restored) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "No revoked invite for that person.",
                });
            }
            await alertInvite(room, input.userId, ctx.user);
        }),

    /**
     * Removes a member (host only; never the room's creator) and revokes
     * their invite, which the host can restore later.
     */
    removeMember: protectedProcedure
        .input(memberInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            ensureAllowed(
                permissionsIn(room, ctx.user.id).manageMembers,
                "Only the host can remove people.",
            );
            ensureRemovable(room, ctx.user.id, input.userId);

            const removed = await db.transaction(async (tx) => {
                const [member] = await tx
                    .delete(collabMember)
                    .where(
                        and(
                            eq(collabMember.roomId, room.id),
                            eq(collabMember.userId, input.userId),
                        ),
                    )
                    .returning({ userId: collabMember.userId });
                if (!member) return false;
                await tx
                    .insert(collabInvite)
                    .values({
                        roomId: room.id,
                        userId: input.userId,
                        invitedBy: ctx.user.id,
                        status: "revoked",
                    })
                    .onConflictDoUpdate({
                        target: [collabInvite.roomId, collabInvite.userId],
                        set: { status: "revoked", updatedAt: new Date() },
                    });
                return true;
            });
            if (!removed) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "That person isn't in the room.",
                });
            }
            // They can't get a new connection token from now on; close the
            // connections they already have.
            await hideInviteAlerts(room.id, input.userId);
            await kickFromRoom(room.id, input.userId, "removed");
        }),

    /**
     * Leaves a room. The room's creator can't leave (they delete it
     * instead); anyone else can be invited back.
     */
    leave: protectedProcedure
        .input(roomInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            ensureAllowed(
                room.hostId !== ctx.user.id,
                "You started this room; delete it instead.",
            );
            await db.transaction(async (tx) => {
                await tx
                    .delete(collabMember)
                    .where(
                        and(
                            eq(collabMember.roomId, room.id),
                            eq(collabMember.userId, ctx.user.id),
                        ),
                    );
                await tx
                    .update(collabInvite)
                    .set({ status: "declined" })
                    .where(
                        and(
                            eq(collabInvite.roomId, room.id),
                            eq(collabInvite.userId, ctx.user.id),
                        ),
                    );
                // Standing in for the host: hand control back.
                if (room.currentHostId === ctx.user.id) {
                    await tx
                        .update(collabRoom)
                        .set({ currentHostId: room.hostId })
                        .where(eq(collabRoom.id, room.id));
                }
            });
            // Close the room in their other tabs too.
            await kickFromRoom(room.id, ctx.user.id, "left");
        }),

    /** Deletes a room for everyone (its creator only). */
    delete: protectedProcedure
        .input(roomInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            ensureAllowed(
                room.hostId === ctx.user.id,
                "Only the person who started the room can delete it.",
            );
            await hideInviteAlerts(room.id);
            await db.delete(collabRoom).where(eq(collabRoom.id, room.id));
            await kickFromRoom(room.id, undefined, "deleted");
        }),

    /**
     * Where and how to connect to the room's live session on the gateway.
     * Null when the gateway isn't configured. A mutation because every call
     * mints a new short-lived token.
     */
    /**
     * Judges the room's shared code for its problem, once, and records it
     * for everyone it counts for (connected members, under most rules).
     */
    submit: protectedProcedure
        .input(
            roomInput.extend({
                code: z.string(),
                languageId: z.string().min(1),
            }),
        )
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            const { problemId } = room;
            if (problemId === null) {
                throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "Sandbox rooms have no problem to submit.",
                });
            }
            ensureAllowed(
                permissionsIn(room, ctx.user.id).submit,
                "Only the host can submit in this room.",
            );
            return submitInRoom(
                { ...room, problemId },
                ctx.user.id,
                input.code,
                input.languageId,
            );
        }),

    /**
     * A submission made in the room, which members fetch when its id shows
     * up in the shared document (so nobody can fake one by editing it).
     */
    getSubmission: protectedProcedure
        .input(roomInput.extend({ submissionId: z.string().min(1) }))
        .query(async ({ ctx, input }) => {
            await requireMember(input.roomId, ctx.user.id);
            const found = await getRoomSubmission(
                input.roomId,
                input.submissionId,
            );
            if (!found) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "No such submission in this room.",
                });
            }
            return found;
        }),

    /** The room's submissions, newest first. */
    listSubmissions: protectedProcedure
        .input(roomInput)
        .query(async ({ ctx, input }) => {
            await requireMember(input.roomId, ctx.user.id);
            return listRoomSubmissions(input.roomId);
        }),

    getConnection: protectedProcedure
        .input(roomInput)
        .mutation(async ({ ctx, input }) => {
            const room = await requireMember(input.roomId, ctx.user.id);
            if (!env.LSP_GATEWAY_URL || !env.LSP_GATEWAY_SECRET) return null;

            const base = env.LSP_GATEWAY_URL.replace(/\/+$/, "");
            return {
                url: `${base}/collab/${room.id}`,
                token: signGatewayToken(
                    {
                        sub: ctx.user.id,
                        srv: `collab:${room.id}`,
                        /** Shown to teammates next to this user's cursor. */
                        name: ctx.user.name,
                        /** The room's creator, who gets host control back on rejoining. */
                        creator: room.hostId === ctx.user.id,
                        max: room.rules.maxParticipants,
                    },
                    env.LSP_GATEWAY_SECRET,
                ),
            };
        }),
});
