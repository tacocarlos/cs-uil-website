import z from "zod";
import { and, count, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { db } from "~/server/db";
import { alert } from "~/server/db/schema/alerts";

/** How many alerts the bell lists. Older ones stay until dismissed. */
export const ALERT_LIST_LIMIT = 30;

/** How far back `recent` looks: enough to cover a missed poll or two. */
const RECENT_MS = 10 * 60 * 1000;

/** The signed-in user's alerts that haven't been dismissed. */
function mine(userId: string) {
    return and(eq(alert.userId, userId), isNull(alert.deletedAt));
}

// Every signed-in user has their own alerts, and only sees and changes
// those.
export const alertRouter = createTRPCRouter({
    /** The most recent alerts, newest first. */
    list: protectedProcedure.query(({ ctx }) =>
        db
            .select({
                id: alert.id,
                createdAt: alert.createdAt,
                readAt: alert.readAt,
                content: alert.content,
                redirectUrl: alert.redirectUrl,
                metadata: alert.metadata,
            })
            .from(alert)
            .where(mine(ctx.user.id))
            .orderBy(desc(alert.createdAt), desc(alert.id))
            .limit(ALERT_LIST_LIMIT),
    ),

    /**
     * Unread alerts from the last few minutes, newest first, for pop-up
     * notices while the site is open. Polled often, so it stays small.
     */
    recent: protectedProcedure.query(({ ctx }) =>
        db
            .select({
                id: alert.id,
                content: alert.content,
                redirectUrl: alert.redirectUrl,
                metadata: alert.metadata,
            })
            .from(alert)
            .where(
                and(
                    mine(ctx.user.id),
                    isNull(alert.readAt),
                    gt(alert.createdAt, new Date(Date.now() - RECENT_MS)),
                ),
            )
            .orderBy(desc(alert.createdAt), desc(alert.id))
            .limit(10),
    ),

    /** Unread alerts, for the badge on the bell. Polled. */
    unreadCount: protectedProcedure.query(async ({ ctx }) => {
        const [row] = await db
            .select({ count: count() })
            .from(alert)
            .where(and(mine(ctx.user.id), isNull(alert.readAt)));
        return row?.count ?? 0;
    }),

    /** Marks the given alerts read, or every alert without `ids`. */
    markRead: protectedProcedure
        .input(z.object({ ids: z.array(z.number().int()).max(100).optional() }))
        .mutation(async ({ ctx, input }) => {
            await db
                .update(alert)
                .set({ readAt: new Date() })
                .where(
                    and(
                        mine(ctx.user.id),
                        isNull(alert.readAt),
                        input.ids ? inArray(alert.id, input.ids) : undefined,
                    ),
                );
        }),

    /** Hides an alert from the list for good. */
    dismiss: protectedProcedure
        .input(z.object({ id: z.number().int() }))
        .mutation(async ({ ctx, input }) => {
            await db
                .update(alert)
                .set({ deletedAt: new Date() })
                .where(and(mine(ctx.user.id), eq(alert.id, input.id)));
        }),
});
