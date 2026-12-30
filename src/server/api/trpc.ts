/**
 * YOU PROBABLY DON'T NEED TO EDIT THIS FILE, UNLESS:
 * 1. You want to modify request context (see Part 1).
 * 2. You want to create a new middleware or type of procedure (see Part 3).
 *
 * TL;DR - This is where all the tRPC server stuff is created and plugged in. The pieces you will
 * need to use are documented accordingly near the end.
 */
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import { auth } from "auth";
import { env } from "~/env";
import {
    PRACTICE_ONLY_MESSAGE,
    PRACTICE_ONLY_MUTATIONS,
} from "~/lib/auth/acting";
import { isSiteAdmin } from "~/lib/auth/roles";
import { isPracticeOnly } from "~/server/acting";
import {
    getActiveMembership,
    isSchoolTeacher,
    type ActiveMembership,
} from "~/server/organizations";
import { contestManagerFor } from "~/server/contests";

/**
 * 1. CONTEXT
 *
 * This section defines the "contexts" that are available in the backend API.
 *
 * These allow you to access things when processing a request, like the database, the session, etc.
 *
 * This helper generates the "internals" for a tRPC context. The API handler and RSC clients each
 * wrap this and provides the required context.
 *
 * @see https://trpc.io/docs/server/context
 */
export const createTRPCContext = async (opts: { headers: Headers }) => {
    // Resolved once per request from the session cookie. Procedures must use
    // this (never a user ID sent by the client) to decide who is asking.
    const session = await auth.api.getSession({ headers: opts.headers });
    // The user's role in their active school, looked up on first use.
    let membership: Promise<ActiveMembership | null> | undefined;
    return {
        ...opts,
        session,
        getActiveMembership: () =>
            (membership ??= session
                ? getActiveMembership(session)
                : Promise.resolve(null)),
    };
};

/**
 * 2. INITIALIZATION
 *
 * This is where the tRPC API is initialized, connecting the context and transformer. We also parse
 * ZodErrors so that you get typesafety on the frontend if your procedure fails due to validation
 * errors on the backend.
 */
const t = initTRPC.context<typeof createTRPCContext>().create({
    transformer: superjson,
    errorFormatter({ shape, error }) {
        return {
            ...shape,
            data: {
                ...shape.data,
                zodError:
                    error.cause instanceof ZodError
                        ? error.cause.flatten()
                        : null,
            },
        };
    },
});

/**
 * Create a server-side caller.
 *
 * @see https://trpc.io/docs/server/server-side-calls
 */
export const createCallerFactory = t.createCallerFactory;

/**
 * 3. ROUTER & PROCEDURE (THE IMPORTANT BIT)
 *
 * These are the pieces you use to build your tRPC API. You should import these a lot in the
 * "/src/server/api/routers" directory.
 */

/**
 * This is how you create new routers and sub-routers in your tRPC API.
 *
 * @see https://trpc.io/docs/router
 */
export const createTRPCRouter = t.router;

/**
 * Middleware for timing procedure execution and adding an artificial delay in development.
 *
 * You can remove this if you don't like it, but it can help catch unwanted waterfalls by simulating
 * network latency that would occur in production but not in local development.
 */
const timingMiddleware = t.middleware(async ({ next, path }) => {
    const start = Date.now();

    // Not t._config.isDev: that's also true in tests, where the delay
    // only slows things down.
    if (env.NODE_ENV === "development") {
        // artificial delay in dev
        const waitMs = Math.floor(Math.random() * 400) + 100;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    const result = await next();

    const end = Date.now();
    console.log(`[TRPC] ${path} took ${end - start}ms to execute`);

    return result;
});

/**
 * Refuses changes, other than solving practice problems, while a teacher is
 * acting as a student. On every procedure, so new mutations are covered without doing anything.
 */
const practiceOnlyMiddleware = t.middleware(
    async ({ ctx, type, path, next }) => {
        if (
            type === "mutation" &&
            !PRACTICE_ONLY_MUTATIONS.has(path) &&
            ctx.session &&
            (await isPracticeOnly(ctx.session.session))
        ) {
            throw new TRPCError({
                code: "FORBIDDEN",
                message: PRACTICE_ONLY_MESSAGE,
            });
        }
        return next();
    },
);

/**
 * Public (unauthenticated) procedure
 *
 * This is the base piece you use to build new queries and mutations on your tRPC API. It does not
 * guarantee that a user querying is authorized, but you can still access user session data if they
 * are logged in.
 */
export const publicProcedure = t.procedure
    .use(timingMiddleware)
    .use(practiceOnlyMiddleware);

/**
 * Requires a signed-in user, available as `ctx.user`. Use `ctx.user.id` for
 * "my" data; never accept the caller's user ID as input.
 */
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
    if (!ctx.session) {
        throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "You must be signed in.",
        });
    }
    return next({
        ctx: { session: ctx.session, user: ctx.session.user },
    });
});

/**
 * Requires a teacher (owner or admin) of the active school, available as
 * `ctx.organizationId`. Only show or change that school's students' data.
 */
export const teacherProcedure = protectedProcedure.use(
    async ({ ctx, next }) => {
        const membership = await ctx.getActiveMembership();
        if (!membership || !isSchoolTeacher(membership)) {
            throw new TRPCError({
                code: "FORBIDDEN",
                message: "Only teachers can do that.",
            });
        }
        return next({ ctx: { organizationId: membership.organizationId } });
    },
);

/**
 * Requires a teacher of the active school or a site admin, available as
 * `ctx.manager`. Procedures then check the specific contest with
 * `requireManagedContest` (src/server/contests.ts).
 */
export const contestManagerProcedure = protectedProcedure.use(
    async ({ ctx, next }) => {
        const manager = contestManagerFor(
            ctx.user,
            await ctx.getActiveMembership(),
        );
        if (!manager.siteAdmin && !manager.organizationId) {
            throw new TRPCError({
                code: "FORBIDDEN",
                message: "Only teachers and site admins can do that.",
            });
        }
        return next({ ctx: { manager } });
    },
);

/** Requires a site admin (global role), who can manage every school. */
export const siteAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
    if (!isSiteAdmin(ctx.user.role)) {
        throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only site admins can do that.",
        });
    }
    return next();
});
