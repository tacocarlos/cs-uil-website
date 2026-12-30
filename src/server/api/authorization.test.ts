/**
 * Every tRPC procedure must be deliberately classified here. Adding a
 * procedure without listing it fails the first test, so nothing ships
 * accidentally public.
 *
 * The rejection tests never reach the database: the auth middleware runs
 * before input parsing and the procedure body, and the caller's school
 * membership is supplied by the test instead of looked up.
 */
import { describe, expect, test } from "vitest";
import { TRPCError } from "@trpc/server";
import { type MemberRole } from "~/lib/auth/organizations";
import { appRouter, createCaller } from "./root";

/**
 * contest-manager: teachers of the active school or site admins (each
 * procedure then checks the specific contest).
 */
type Access =
    | "public"
    | "signed-in"
    | "teacher"
    | "contest-manager"
    | "site-admin";

const ACCESS: Record<string, Access> = {
    // Site-wide user management
    "admin.listUsers": "site-admin",
    "admin.banUser": "site-admin",
    "admin.unbanUser": "site-admin",
    "admin.listActAsLog": "site-admin",
    // Site analytics
    "analytics.summary": "site-admin",
    "analytics.daily": "site-admin",
    "analytics.retention": "site-admin",
    // Contests
    "contest.getAll": "public",
    "contest.getById": "public",
    "contest.getManaged": "contest-manager",
    "contest.getInvitations": "teacher",
    "contest.respondToInvitation": "teacher",
    "contest.getAllSubmissions": "contest-manager",
    "contest.getLeaderboard": "signed-in",
    "contest.isEnrolled": "signed-in",
    "contest.enroll": "signed-in",
    "contest.getMyBestPerProblem": "signed-in",
    "contest.submitCode": "signed-in",
    "contest.create": "contest-manager",
    "contest.update": "contest-manager",
    "contest.setStatus": "contest-manager",
    "contest.delete": "contest-manager",
    "contest.addProblem": "contest-manager",
    "contest.removeProblem": "contest-manager",
    "contest.updateProblem": "contest-manager",
    // Running code
    "execute.getJudge0Status": "teacher",
    "execute.getLanguages": "public",
    "execute.runCode": "signed-in",
    "execute.submitCode": "signed-in",
    // Alerts (notifications): each user's own
    "alert.list": "signed-in",
    "alert.recent": "signed-in",
    "alert.unreadCount": "signed-in",
    "alert.markRead": "signed-in",
    "alert.dismiss": "signed-in",
    // Collaborative rooms: anyone signed in; each procedure then checks
    // room membership and the room's rules
    "collab.create": "signed-in",
    "collab.listMine": "signed-in",
    "collab.get": "signed-in",
    "collab.invitation": "signed-in",
    "collab.pendingInvites": "signed-in",
    "collab.joinLink": "signed-in",
    "collab.joinLinkInfo": "signed-in",
    "collab.joinByLink": "signed-in",
    // Friends: each user's own
    "friend.list": "signed-in",
    "friend.classmates": "signed-in",
    "friend.request": "signed-in",
    "friend.respond": "signed-in",
    "friend.cancel": "signed-in",
    "friend.remove": "signed-in",
    "collab.submit": "signed-in",
    "collab.getSubmission": "signed-in",
    "collab.listSubmissions": "signed-in",
    "collab.invite": "signed-in",
    "collab.respondToInvite": "signed-in",
    "collab.revokeInvite": "signed-in",
    "collab.restoreInvite": "signed-in",
    "collab.removeMember": "signed-in",
    "collab.leave": "signed-in",
    "collab.delete": "signed-in",
    "collab.getConnection": "signed-in",
    // Feature requests: anyone signed in submits; site admins respond
    "featureRequest.submit": "signed-in",
    "featureRequest.getMine": "signed-in",
    "featureRequest.delete": "signed-in",
    "featureRequest.getAll": "site-admin",
    "featureRequest.respond": "site-admin",
    // Returns null (no LSP) when signed out rather than rejecting.
    "lsp.getSession": "public",
    // PrairieLearn practice tests: site admins turn them on for a school;
    // its teachers connect a course and link students
    "prairielearn.getStatus": "teacher",
    "prairielearn.connect": "teacher",
    "prairielearn.disconnect": "teacher",
    "prairielearn.sync": "teacher",
    "prairielearn.listUsers": "teacher",
    "prairielearn.setLink": "teacher",
    "prairielearn.getStudentResults": "teacher",
    "prairielearn.getAccess": "site-admin",
    "prairielearn.setEnabled": "site-admin",
    // Problem content
    "problem.getMinimalProblems": "public",
    "problem.getProblemById": "public",
    "problem.getProblemPreview": "public",
    // Practice submissions
    "submission.getProblemSubmissions": "signed-in",
    // Signed-out visitors get no progress.
    "submission.getMyProblemProgress": "public",
    "submission.getAcceptedSubmissions": "signed-in",
    "submission.getDeniedSubmissions": "signed-in",
    "submission.getRecentOrgSubmission": "teacher",
    "submission.overrideSubmission": "teacher",
    // School classification: teachers edit their own school, site admins
    // any school
    "school.lookup": "contest-manager",
    "school.activeRole": "signed-in",
    "school.getMine": "teacher",
    "school.setMyClassification": "teacher",
    "school.regenerateJoinCode": "teacher",
    "school.listMembers": "teacher",
    "school.removeMember": "teacher",
    "school.setFormer": "teacher",
    "school.join": "signed-in",
    "school.listMine": "signed-in",
    "school.leave": "signed-in",
    "school.listTeachers": "site-admin",
    "school.setMemberRole": "site-admin",
    "school.removeFromSchool": "site-admin",
    "school.rename": "site-admin",
    "school.delete": "site-admin",
    "school.search": "site-admin",
    "school.setClassification": "site-admin",
    "school.create": "site-admin",
    "school.addTeacher": "site-admin",
    // Own account
    "user.getMe": "signed-in",
    "user.getActing": "signed-in",
    "user.toggleLeaderboardVisibility": "signed-in",
    "user.setGlobalLeaderboardVisibility": "signed-in",
    // Written tests: teachers only, for their own school's students
    "written.getLeaderboard": "teacher",
    "written.getAvailableCompetitions": "teacher",
    "written.getMostRecentCompetition": "teacher",
    "written.getAvailableYears": "teacher",
    "written.getStatistics": "teacher",
    "written.addScore": "teacher",
    "written.getScores": "teacher",
    "written.updateScore": "teacher",
    "written.deleteScore": "teacher",
    "written.getAllUsers": "teacher",
};

const procedurePaths = Object.keys(appRouter._def.procedures).sort();

type Caller = ReturnType<typeof createCaller>;

/**
 * A caller who is signed out (null), signed in with no active school
 * ("no-school"), a site admin with no active school ("site-admin"), or
 * signed in with the given role in their active school.
 */
function callerAs(who: MemberRole | "no-school" | "site-admin" | null): Caller {
    const session =
        who === null
            ? null
            : {
                  user: {
                      id: `test-${who}`,
                      role: who === "site-admin" ? "site-admin" : "student",
                  },
                  session: { id: "s", userId: `test-${who}` },
              };
    const membership =
        who === null || who === "no-school" || who === "site-admin"
            ? null
            : { organizationId: "test-school", role: who };
    return createCaller({
        headers: new Headers(),
        session: session as never,
        getActiveMembership: async () => membership,
    });
}

/** Calls a procedure by path, returning the tRPC error code it throws. */
async function errorCode(caller: Caller, path: string): Promise<string> {
    const [namespace, name] = path.split(".") as [string, string];
    const group = caller[namespace as keyof Caller] as unknown as Record<
        string,
        (input?: unknown) => Promise<unknown>
    >;
    try {
        await group[name]!(undefined);
    } catch (error) {
        if (error instanceof TRPCError) return error.code;
        throw error;
    }
    return "NO_ERROR";
}

const pathsWith = (access: Access) =>
    procedurePaths.filter((p) => ACCESS[p] === access);

describe("authorization", () => {
    test("every procedure is classified", () => {
        expect(procedurePaths).toEqual(Object.keys(ACCESS).sort());
    });

    test.each([
        ...pathsWith("signed-in"),
        ...pathsWith("teacher"),
        ...pathsWith("contest-manager"),
        ...pathsWith("site-admin"),
    ])("%s rejects signed-out callers", async (path) => {
        expect(await errorCode(callerAs(null), path)).toBe("UNAUTHORIZED");
    });

    test.each(pathsWith("teacher"))("%s rejects students", async (path) => {
        expect(await errorCode(callerAs("member"), path)).toBe("FORBIDDEN");
    });

    test.each(pathsWith("teacher"))(
        "%s rejects users without an active school",
        async (path) => {
            expect(await errorCode(callerAs("no-school"), path)).toBe(
                "FORBIDDEN",
            );
        },
    );

    test.each(pathsWith("teacher"))(
        "%s lets school owners and admins past the role check",
        async (path) => {
            for (const role of ["owner", "admin"] as const) {
                // Passes auth, then fails on the missing input (or DB);
                // either way, not an auth error.
                const code = await errorCode(callerAs(role), path).catch(
                    () => "OTHER",
                );
                expect(["UNAUTHORIZED", "FORBIDDEN"]).not.toContain(code);
            }
        },
    );

    test.each(pathsWith("contest-manager"))(
        "%s rejects students and users without an active school",
        async (path) => {
            for (const who of ["member", "no-school"] as const) {
                expect(await errorCode(callerAs(who), path)).toBe("FORBIDDEN");
            }
        },
    );

    test.each(pathsWith("contest-manager"))(
        "%s lets teachers and site admins past the role check",
        async (path) => {
            // "site-admin" here has no school, so it passes as a site admin.
            for (const who of ["owner", "admin", "site-admin"] as const) {
                const code = await errorCode(callerAs(who), path).catch(
                    () => "OTHER",
                );
                expect(["UNAUTHORIZED", "FORBIDDEN"]).not.toContain(code);
            }
        },
    );

    test.each(pathsWith("site-admin"))(
        "%s rejects school owners who aren't site admins",
        async (path) => {
            expect(await errorCode(callerAs("owner"), path)).toBe("FORBIDDEN");
        },
    );

    test.each(pathsWith("site-admin"))(
        "%s lets site admins past the role check",
        async (path) => {
            const code = await errorCode(callerAs("site-admin"), path).catch(
                () => "OTHER",
            );
            expect(["UNAUTHORIZED", "FORBIDDEN"]).not.toContain(code);
        },
    );
});
