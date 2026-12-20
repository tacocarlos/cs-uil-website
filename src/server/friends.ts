import { TRPCError } from "@trpc/server";
import { and, count, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "~/server/db";
import { alert } from "~/server/db/schema/alerts";
import { user } from "~/server/db/schema/auth";
import { friendship, type Friendship } from "~/server/db/schema/friends";
import { member } from "~/server/db/schema/organization";
import { sendAlert } from "~/server/alerts";

/** Friend requests one user may send per hour. */
export const FRIEND_REQUESTS_PER_HOUR = 30;
/** How long after a declined request before asking the same person again. */
export const ASK_AGAIN_AFTER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type Pair = Pick<
    Friendship,
    "requesterId" | "addresseeId" | "status" | "respondedAt"
>;

/**
 * Where two users stand, from `me`'s side:
 * - friends
 * - incoming: they asked me
 * - outgoing: I asked them
 * - declined: they declined my request recently, so I can't ask yet
 * - none: nothing, or nothing current (I declined them, or long ago)
 */
export type Relation =
    | { kind: "friends" }
    | { kind: "incoming" }
    | { kind: "outgoing" }
    | { kind: "declined"; askAgainAt: Date }
    | { kind: "none" };

export function relationFor(
    pair: Pair | undefined,
    me: string,
    now = new Date(),
): Relation {
    if (!pair) return { kind: "none" };
    if (pair.status === "accepted") return { kind: "friends" };
    const mine = pair.requesterId === me;
    if (pair.status === "pending") {
        return { kind: mine ? "outgoing" : "incoming" };
    }
    // Declined. Whoever declined can always ask the other themselves.
    if (!mine) return { kind: "none" };
    const askAgainAt = new Date(
        (pair.respondedAt ?? now).getTime() + ASK_AGAIN_AFTER_DAYS * DAY_MS,
    );
    return askAgainAt > now
        ? { kind: "declined", askAgainAt }
        : { kind: "none" };
}

/** What a friend request from `me` should do, given where we stand. */
export function decideRequest(
    pair: Pair | undefined,
    me: string,
    now = new Date(),
):
    | "create"
    | "renew"
    | "accept"
    | "already-friends"
    | "already-requested"
    | { wait: Date } {
    const relation = relationFor(pair, me, now);
    switch (relation.kind) {
        case "friends":
            return "already-friends";
        case "outgoing":
            return "already-requested";
        // They'd asked me: asking back means yes.
        case "incoming":
            return "accept";
        case "declined":
            return { wait: relation.askAgainAt };
        case "none":
            return pair ? "renew" : "create";
    }
}

function pairWhere(a: string, b: string) {
    return or(
        and(eq(friendship.requesterId, a), eq(friendship.addresseeId, b)),
        and(eq(friendship.requesterId, b), eq(friendship.addresseeId, a)),
    );
}

async function pairOf(a: string, b: string) {
    const [row] = await db
        .select()
        .from(friendship)
        .where(pairWhere(a, b))
        .limit(1);
    return row;
}

/** Hides `to`'s friend-request alerts from `from` (answered or withdrawn). */
async function hideRequestAlerts(to: string, from: string) {
    await db
        .update(alert)
        .set({ deletedAt: new Date() })
        .where(
            and(
                eq(alert.userId, to),
                isNull(alert.deletedAt),
                sql`${alert.metadata}->>'kind' = 'friend-request'`,
                sql`${alert.metadata}->>'fromUserId' = ${from}`,
            ),
        );
}

async function alertRequest(me: { id: string; name: string }, to: string) {
    await sendAlert([to], {
        content: `${me.name} sent you a friend request`,
        redirectUrl: "/friends",
        metadata: { kind: "friend-request", fromUserId: me.id },
    });
}

async function accept(row: Friendship, me: { id: string; name: string }) {
    await db
        .update(friendship)
        .set({ status: "accepted", respondedAt: new Date() })
        .where(eq(friendship.id, row.id));
    await hideRequestAlerts(me.id, row.requesterId);
    await sendAlert([row.requesterId], {
        content: `${me.name} accepted your friend request`,
        redirectUrl: "/friends",
        metadata: { kind: "friend-accepted", userId: me.id },
    });
}

/**
 * Sends `me`'s friend request to `targetId` (or accepts theirs, if they'd
 * already asked). Returns what happened.
 */
export async function requestFriend(
    me: { id: string; name: string },
    targetId: string,
): Promise<"requested" | "accepted" | "already-friends" | "already-requested"> {
    if (targetId === me.id) {
        throw new TRPCError({
            code: "BAD_REQUEST",
            message: "You can't add yourself.",
        });
    }
    const [recent] = await db
        .select({ count: count() })
        .from(friendship)
        .where(
            and(
                eq(friendship.requesterId, me.id),
                gt(
                    friendship.requestedAt,
                    new Date(Date.now() - 60 * 60 * 1000),
                ),
            ),
        );
    if ((recent?.count ?? 0) >= FRIEND_REQUESTS_PER_HOUR) {
        throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "You've sent a lot of friend requests. Try again later.",
        });
    }

    const row = await pairOf(me.id, targetId);
    const decision = decideRequest(row, me.id);
    if (typeof decision === "object") {
        throw new TRPCError({
            code: "FORBIDDEN",
            message: `They didn't accept your last request. You can ask again after ${decision.wait.toLocaleDateString("en-US", { month: "long", day: "numeric" })}.`,
        });
    }
    switch (decision) {
        case "already-friends":
        case "already-requested":
            return decision;
        case "accept":
            await accept(row!, me);
            return "accepted";
        case "renew":
            await db
                .update(friendship)
                .set({
                    requesterId: me.id,
                    addresseeId: targetId,
                    status: "pending",
                    requestedAt: new Date(),
                    respondedAt: null,
                })
                .where(eq(friendship.id, row!.id));
            break;
        case "create": {
            const [created] = await db
                .insert(friendship)
                .values({ requesterId: me.id, addresseeId: targetId })
                .onConflictDoNothing()
                .returning({ id: friendship.id });
            // They asked at the same moment: start over with their row.
            if (!created) return requestFriend(me, targetId);
            break;
        }
    }
    await alertRequest(me, targetId);
    return "requested";
}

/** Accepts or declines `fromId`'s request to `me`. */
export async function respondToRequest(
    me: { id: string; name: string },
    fromId: string,
    acceptIt: boolean,
) {
    const [row] = await db
        .select()
        .from(friendship)
        .where(
            and(
                eq(friendship.requesterId, fromId),
                eq(friendship.addresseeId, me.id),
                eq(friendship.status, "pending"),
            ),
        );
    if (!row) {
        throw new TRPCError({
            code: "NOT_FOUND",
            message: "That request isn't waiting any more.",
        });
    }
    if (acceptIt) {
        await accept(row, me);
        return;
    }
    await db
        .update(friendship)
        .set({ status: "declined", respondedAt: new Date() })
        .where(eq(friendship.id, row.id));
    await hideRequestAlerts(me.id, fromId);
}

/** Withdraws `me`'s pending request to `toId`. */
export async function cancelRequest(me: string, toId: string) {
    await db
        .delete(friendship)
        .where(
            and(
                eq(friendship.requesterId, me),
                eq(friendship.addresseeId, toId),
                eq(friendship.status, "pending"),
            ),
        );
    await hideRequestAlerts(toId, me);
}

/** Ends a friendship (either friend may). */
export async function removeFriend(me: string, otherId: string) {
    await db
        .delete(friendship)
        .where(and(pairWhere(me, otherId), eq(friendship.status, "accepted")));
}

/** Whether two users are friends. */
export async function areFriends(a: string, b: string) {
    const row = await pairOf(a, b);
    return row?.status === "accepted";
}

const person = {
    userId: user.id,
    name: user.name,
    username: sql<
        string | null
    >`coalesce(${user.displayUsername}, ${user.username})`,
    image: user.image,
};

/**
 * `me`'s friends, requests to them, and requests they sent that are still
 * waiting (or were declined recently).
 */
export async function listFriends(me: string) {
    const rows = await db
        .select({ pair: friendship, ...person })
        .from(friendship)
        .innerJoin(
            user,
            sql`${user.id} = case when ${friendship.requesterId} = ${me} then ${friendship.addresseeId} else ${friendship.requesterId} end`,
        )
        .where(
            or(eq(friendship.requesterId, me), eq(friendship.addresseeId, me)),
        )
        .orderBy(user.name);
    const now = new Date();
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const { pair, ...who } of rows) {
        const relation = relationFor(pair, me, now);
        if (relation.kind === "friends") friends.push(who);
        else if (relation.kind === "incoming") {
            incoming.push({ ...who, requestedAt: pair.requestedAt });
        } else if (relation.kind === "outgoing") {
            outgoing.push({ ...who, askAgainAt: null });
        } else if (relation.kind === "declined") {
            outgoing.push({ ...who, askAgainAt: relation.askAgainAt });
        }
    }
    return { friends, incoming, outgoing };
}

/**
 * Current students at `me`'s schools (not former ones), and where `me`
 * stands with each. Names and usernames only: no emails.
 */
export async function listClassmates(me: string) {
    const mine = db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(and(eq(member.userId, me), isNull(member.formerAt)));
    const students = await db
        .selectDistinct(person)
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(
            and(
                inArray(member.organizationId, mine),
                eq(member.role, "member"),
                isNull(member.formerAt),
                ne(member.userId, me),
            ),
        )
        .orderBy(user.name)
        .limit(1000);
    if (students.length === 0) return [];

    const pairs = await db
        .select()
        .from(friendship)
        .where(
            or(
                and(
                    eq(friendship.requesterId, me),
                    inArray(
                        friendship.addresseeId,
                        students.map((s) => s.userId),
                    ),
                ),
                and(
                    eq(friendship.addresseeId, me),
                    inArray(
                        friendship.requesterId,
                        students.map((s) => s.userId),
                    ),
                ),
            ),
        );
    const byOther = new Map(
        pairs.map((p) => [
            p.requesterId === me ? p.addresseeId : p.requesterId,
            p,
        ]),
    );
    const now = new Date();
    return students.map((s) => ({
        ...s,
        relation: relationFor(byOther.get(s.userId), me, now),
    }));
}

/** Whether `otherId` is a current student at one of `me`'s schools. */
export async function isClassmate(me: string, otherId: string) {
    const mine = alias(member, "mine");
    const [row] = await db
        .select({ one: sql`1` })
        .from(member)
        .innerJoin(
            mine,
            and(
                eq(mine.organizationId, member.organizationId),
                eq(mine.userId, me),
                isNull(mine.formerAt),
            ),
        )
        .where(
            and(
                eq(member.userId, otherId),
                eq(member.role, "member"),
                isNull(member.formerAt),
            ),
        )
        .limit(1);
    return !!row;
}
