/**
 * "Act as": a site admin using the site as any user, or a teacher opening
 * the account of one of their school's current students, e.g. so the student
 * can solve problems on the teacher's laptop. The server side is
 * src/server/act-as-plugin.ts. Kept free of server imports so client
 * components can use it.
 */

/** How long acting as someone lasts, at most. */
export const ACTING_SECONDS = 3 * 60 * 60;

export const PRACTICE_ONLY_MESSAGE =
    "Only practice problems and the online editor work while a teacher is acting as this student.";

/**
 * The tRPC mutations a practice-only session may call: solving
 * practice problems and using the online editor. Everything else is refused in
 * src/server/api/trpc.ts, so new mutations are refused by default.
 */
export const PRACTICE_ONLY_MUTATIONS: ReadonlySet<string> = new Set([
    // Mints a token for editor hints.
    "lsp.getSession",
    // Not in rooms: execute.ts refuses those.
    "execute.runCode",
    "execute.submitCode",
]);

/**
 * The better-auth endpoints a practice-only session may call. Everything else
 * (changing the profile, password, linked accounts, or active school) is
 * refused. Not switching schools also keeps a teacher in their own school.
 */
export const PRACTICE_ONLY_AUTH_PATHS: ReadonlySet<string> = new Set([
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
          practiceOnly: boolean;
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
        practiceOnly: !actor.siteAdmin,
        organizationId: actor.siteAdmin ? null : actor.teachesAt,
    };
}
