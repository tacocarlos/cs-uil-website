import z from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { findUserByIdentifier } from "~/server/users";
import {
    cancelRequest,
    isClassmate,
    listClassmates,
    listFriends,
    removeFriend,
    requestFriend,
    respondToRequest,
} from "~/server/friends";
import { db } from "~/server/db";
import { friendship } from "~/server/db/schema/friends";
import { and, eq, or } from "drizzle-orm";

const userInput = z.object({ userId: z.string().min(1) });

/** Whether `me` and `other` have any request or friendship between them. */
async function haveHistory(me: string, other: string) {
    const [row] = await db
        .select({ id: friendship.id })
        .from(friendship)
        .where(
            or(
                and(
                    eq(friendship.requesterId, me),
                    eq(friendship.addresseeId, other),
                ),
                and(
                    eq(friendship.requesterId, other),
                    eq(friendship.addresseeId, me),
                ),
            ),
        )
        .limit(1);
    return !!row;
}

// Friends: each user's own. Students can see the current students at their
// schools and add them; anyone else is added by exact username or email
// (no browsing or searching other users).
export const friendRouter = createTRPCRouter({
    /** The caller's friends and requests. */
    list: protectedProcedure.query(({ ctx }) => listFriends(ctx.user.id)),

    /** Current students at the caller's schools, and where they stand. */
    classmates: protectedProcedure.query(({ ctx }) =>
        listClassmates(ctx.user.id),
    ),

    /**
     * Sends a friend request: to a classmate (or someone the caller already
     * has a request with) by id, or to anyone by exact username or email.
     */
    request: protectedProcedure
        .input(
            z.union([
                userInput,
                z.object({ identifier: z.string().trim().min(1).max(320) }),
            ]),
        )
        .mutation(async ({ ctx, input }) => {
            let target: { id: string; name?: string } | undefined;
            if ("identifier" in input) {
                target = await findUserByIdentifier(input.identifier);
            } else if (
                (await isClassmate(ctx.user.id, input.userId)) ||
                (await haveHistory(ctx.user.id, input.userId))
            ) {
                target = { id: input.userId };
            }
            if (!target) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "No account has that username or email.",
                });
            }
            const result = await requestFriend(ctx.user, target.id);
            return { result, name: target.name };
        }),

    /** Accepts or declines a request someone sent the caller. */
    respond: protectedProcedure
        .input(userInput.extend({ accept: z.boolean() }))
        .mutation(({ ctx, input }) =>
            respondToRequest(ctx.user, input.userId, input.accept),
        ),

    /** Withdraws the caller's pending request. */
    cancel: protectedProcedure
        .input(userInput)
        .mutation(({ ctx, input }) => cancelRequest(ctx.user.id, input.userId)),

    /** Ends a friendship. */
    remove: protectedProcedure
        .input(userInput)
        .mutation(({ ctx, input }) => removeFriend(ctx.user.id, input.userId)),
});
