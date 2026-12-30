/**
 * "Act as": a site admin using the site as any user, or a teacher viewing
 * it as one of their school's current students. The server side is
 * src/server/act-as-plugin.ts. Kept free of server imports so client
 * components can use it.
 */

/** How long acting as someone lasts, at most. */
export const ACTING_SECONDS = 60 * 60;

export const VIEW_ONLY_MESSAGE =
    "You're only viewing the site as this student. Stop acting as them to make changes.";

/**
 * The tRPC mutations a view-only session may call: ones that change nothing
 * and only prepare what's on the page. Everything else is refused in
 * src/server/api/trpc.ts, so new mutations are refused by default.
 */
export const VIEW_ONLY_MUTATIONS: ReadonlySet<string> = new Set([
    // Mints a token for editor hints.
    "lsp.getSession",
]);

/**
 * The better-auth endpoints a view-only session may call. Everything else
 * (changing the profile, password, linked accounts, or active school) is
 * refused. Not switching schools also keeps a teacher in their own school.
 */
export const VIEW_ONLY_AUTH_PATHS: ReadonlySet<string> = new Set([
    "/get-session",
    "/organization/list",
    "/act-as/stop",
    "/sign-out",
]);

export type ActingRequest = {
    actor: {
        id: string;
        siteAdmin: boolean;
        /** The school they're acting in, if they teach there. */
        teachesAt: string | null;
    };
    target: {
        id: string;
        siteAdmin: boolean;
        banned: boolean;
        /** Teaches at any school. */
        teaches: boolean;
        /** Schools they're a current (not former) student at. */
        studentAt: string[];
    };
};

export type ActingDecision =
    | {
          allowed: true;
          viewOnly: boolean;
          /** School the session is in; null for the user's usual one. */
          organizationId: string | null;
      }
    | { allowed: false; reason: string };

/** Whether `actor` may act as `target`, and what they may do. */
export function decideActing({ actor, target }: ActingRequest): ActingDecision {
    const refuse = (reason: string) => ({ allowed: false as const, reason });

    if (!actor.siteAdmin) {
        // First, so nothing is revealed about users outside the school.
        if (!actor.teachesAt || !target.studentAt.includes(actor.teachesAt)) {
            return refuse(
                "You can only act as current students in your school.",
            );
        }
        // Acting as them would give the teacher access they don't have.
        if (target.siteAdmin || target.teaches) {
            return refuse(
                "You can't act as someone who is also a teacher or site admin.",
            );
        }
    }
    if (actor.id === target.id) return refuse("That's your own account.");
    if (target.banned) {
        return refuse("You can't act as a user who is banned.");
    }
    return {
        allowed: true,
        viewOnly: !actor.siteAdmin,
        organizationId: actor.siteAdmin ? null : actor.teachesAt,
    };
}
