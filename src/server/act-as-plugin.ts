import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
    APIError,
    createAuthEndpoint,
    createAuthMiddleware,
    getSessionFromCtx,
    sessionMiddleware,
} from "better-auth/api";
import {
    deleteSessionCookie,
    expireCookie,
    setSessionCookie,
} from "better-auth/cookies";
import z from "zod";
import {
    ACTING_SECONDS,
    PRACTICE_ONLY_AUTH_PATHS,
    PRACTICE_ONLY_MESSAGE,
} from "~/lib/auth/acting";
import { isPracticeOnly, mayActAs, recordActingEnded } from "~/server/acting";
import { db } from "~/server/db";
import { actAsLog } from "~/server/db/schema/act-as";

/** Session columns better-auth's plugins add, untyped inside a plugin. */
type OurSession = {
    impersonatedBy?: string | null;
    activeOrganizationId?: string | null;
};

/** Who is acting as the session's user, if anyone. */
function actorOf(session: object): string | null {
    return (session as OurSession).impersonatedBy ?? null;
}

/** The actor's own session while they act as someone: a signed cookie. */
function originCookie(ctx: GenericEndpointContext) {
    const { name, attributes } = ctx.context.createAuthCookie("act_as_origin");
    // No maxAge: gone when the browser closes, like the acting session's.
    return {
        name,
        attributes: {
            ...ctx.context.authCookies.sessionToken.attributes,
            ...attributes,
            maxAge: undefined,
        },
    };
}

/** The actor's own session, if this browser has it and it's still valid. */
async function originSession(ctx: GenericEndpointContext) {
    const value = await ctx.getSignedCookie(
        originCookie(ctx).name,
        ctx.context.secret,
    );
    if (!value) return null;
    const [token, dontRemember] = value.split(":");
    const found = await ctx.context.internalAdapter.findSession(token!);
    if (!found || found.session.expiresAt <= new Date()) return null;
    return { ...found, dontRemember: !!dontRemember };
}

/**
 * Acting as another user: src/lib/auth/acting.ts says who may. Like the
 * admin plugin's impersonation (and marked the same way, with the session's
 * `impersonatedBy`), but teachers can use it for their students, it's
 * logged, and it can't be nested. auth.ts refuses the admin plugin's own
 * endpoints so that everything goes through here.
 *
 * The browser gets a separate session as the user, and its own session is
 * put back afterwards.
 */
export const actAs = () =>
    ({
        id: "act-as",
        endpoints: {
            startActingAs: createAuthEndpoint(
                "/act-as/start",
                {
                    method: "POST",
                    body: z.object({ userId: z.string().min(1) }),
                    use: [sessionMiddleware],
                },
                async (ctx) => {
                    const own = ctx.context.session;
                    if (actorOf(own.session)) {
                        throw new APIError("BAD_REQUEST", {
                            message:
                                "You're already acting as someone. Stop first.",
                        });
                    }
                    const decision = await mayActAs(
                        { user: own.user, session: own.session as OurSession },
                        ctx.body.userId,
                    );
                    if (!decision.allowed) {
                        throw new APIError("FORBIDDEN", {
                            message: decision.reason,
                        });
                    }
                    const adapter = ctx.context.internalAdapter;
                    const target = await adapter.findUserById(ctx.body.userId);
                    if (!target) throw new APIError("NOT_FOUND");

                    const expiresAt = new Date(
                        Date.now() + ACTING_SECONDS * 1000,
                    );
                    const session = await adapter.createSession(
                        target.id,
                        true,
                        {
                            impersonatedBy: own.user.id,
                            expiresAt,
                            activeOrganizationId: decision.organizationId,
                        },
                        true,
                    );
                    try {
                        await db.insert(actAsLog).values({
                            actorId: own.user.id,
                            userId: target.id,
                            sessionId: session.id,
                            practiceOnly: decision.practiceOnly,
                            expiresAt,
                        });
                    } catch (err) {
                        // Never act as someone without a record of it.
                        await adapter.deleteSession(session.token);
                        throw err;
                    }

                    const dontRemember = await ctx.getSignedCookie(
                        ctx.context.authCookies.dontRememberToken.name,
                        ctx.context.secret,
                    );
                    deleteSessionCookie(ctx);
                    const origin = originCookie(ctx);
                    await ctx.setSignedCookie(
                        origin.name,
                        `${own.session.token}:${dontRemember ? "true" : ""}`,
                        ctx.context.secret,
                        origin.attributes,
                    );
                    // `true`: the session isn't extended by being used.
                    await setSessionCookie(
                        ctx,
                        { session, user: target },
                        true,
                    );
                    return ctx.json({ practiceOnly: decision.practiceOnly });
                },
            ),
            /**
             * Back to the actor's own session, also when the acting one has
             * already expired. `restored` is false if their own has ended
             * too, and they have to sign in again.
             */
            stopActingAs: createAuthEndpoint(
                "/act-as/stop",
                { method: "POST", requireHeaders: true },
                async (ctx) => {
                    const current = await getSessionFromCtx(ctx);
                    const actorId = current && actorOf(current.session);
                    if (current && !actorId) {
                        throw new APIError("BAD_REQUEST", {
                            message: "You aren't acting as anyone.",
                        });
                    }
                    const origin = await originSession(ctx);
                    if (current) {
                        await ctx.context.internalAdapter.deleteSession(
                            current.session.token,
                        );
                    }
                    deleteSessionCookie(ctx);
                    expireCookie(ctx, originCookie(ctx));
                    if (!origin || (actorId && origin.user.id !== actorId)) {
                        return ctx.json({ restored: false });
                    }
                    await setSessionCookie(ctx, origin, origin.dontRemember);
                    return ctx.json({ restored: true });
                },
            ),
        },
        hooks: {
            before: [
                {
                    matcher: (ctx) =>
                        !!ctx.path && !PRACTICE_ONLY_AUTH_PATHS.has(ctx.path),
                    handler: createAuthMiddleware(async (ctx) => {
                        if (!ctx.headers) return;
                        const current = await getSessionFromCtx(ctx);
                        if (
                            current &&
                            (await isPracticeOnly(
                                current.session as OurSession,
                            ))
                        ) {
                            throw new APIError("FORBIDDEN", {
                                message: PRACTICE_ONLY_MESSAGE,
                            });
                        }
                    }),
                },
            ],
            after: [
                {
                    // Signing out while acting as someone ends the actor's
                    // own session too, rather than leaving it behind.
                    matcher: (ctx) => ctx.path === "/sign-out",
                    handler: createAuthMiddleware(async (ctx) => {
                        const origin = await originSession(ctx);
                        if (origin) {
                            await ctx.context.internalAdapter.deleteSession(
                                origin.session.token,
                            );
                        }
                        expireCookie(ctx, originCookie(ctx));
                    }),
                },
            ],
        },
        init: () => ({
            options: {
                databaseHooks: {
                    session: {
                        delete: {
                            // However it ends: stopping, signing out, or
                            // the user being banned.
                            after: async (session) => {
                                if (!session.impersonatedBy) return;
                                try {
                                    await recordActingEnded([session.id]);
                                } catch (err) {
                                    console.error(
                                        "[act-as] Failed to log the end:",
                                        err,
                                    );
                                }
                            },
                        },
                    },
                },
            },
        }),
    }) satisfies BetterAuthPlugin;
