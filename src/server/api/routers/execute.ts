import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import {
    createTRPCRouter,
    protectedProcedure,
    publicProcedure,
    teacherProcedure,
} from "~/server/api/trpc";
import { eq, and } from "drizzle-orm";
import { diffChars } from "diff";
import { problemRun, submission } from "~/server/db/schema/submission";
import { DEFAULT_MAX_POINTS, practicePoints } from "~/lib/problems/scoring";
import { gradeSubmission } from "~/lib/problems/judge/grade-submission";
import {
    fetchJudge0Languages,
    fetchJudge0Status,
    judge0ResultSchema,
    runOnJudge0,
} from "~/lib/problems/execute/judge0";
import { PRACTICE_ONLY_MESSAGE } from "~/lib/auth/acting";
import { isPracticeOnly } from "~/server/acting";
import { ensureAllowed, permissionsIn, requireMember } from "~/server/collab";
import { cacheRun, cachedRun, runCacheKey } from "~/server/run-cache";

function diffStrings(a: string, b: string): string {
    const changes: Array<{
        added?: boolean;
        removed?: boolean;
        value: string;
    }> = diffChars(a, b);

    return changes
        .map((part) => {
            if (part.added) return `{+${part.value}+}`;
            if (part.removed) return `[-${part.value}-]`;
            return part.value; // unchanged
        })
        .join("");
}

export const executeRouter = createTRPCRouter({
    getJudge0Status: teacherProcedure.query(() => fetchJudge0Status()),

    getLanguages: publicProcedure.query(() => fetchJudge0Languages()),

    // Signed-in only: runs cost Judge0 capacity. Practice pages pass
    // `problemId` so the problem shows as started; the sandbox and contests
    // don't. Rooms pass `roomId`: the room's rules decide who may run, and
    // whether identical runs share a result for a couple of minutes.
    runCode: protectedProcedure
        .input(
            z.object({
                code: z.string(),
                input: z.string(),
                languageId: z.string(),
                problemId: z.number().optional(),
                roomId: z.string().min(1).optional(),
            }),
        )
        .output(
            judge0ResultSchema.extend({
                /** A teammate's identical run, shared from the run cache. */
                cached: z.boolean().optional(),
            }),
        )
        .mutation(async ({ ctx, input }) => {
            let problemId = input.problemId;
            let cacheKey: string | undefined;
            if (input.roomId !== undefined) {
                if (await isPracticeOnly(ctx.session.session)) {
                    throw new TRPCError({
                        code: "FORBIDDEN",
                        message: PRACTICE_ONLY_MESSAGE,
                    });
                }
                const room = await requireMember(input.roomId, ctx.user.id);
                ensureAllowed(
                    permissionsIn(room, ctx.user.id).run,
                    "Only the host can run code in this room.",
                );
                problemId = room.problemId ?? undefined;
                if (room.rules.shareRuns) {
                    cacheKey = runCacheKey({ ...input, roomId: room.id });
                }
            }

            if (problemId !== undefined) {
                // Recorded before running, so code that fails still counts.
                await db
                    .insert(problemRun)
                    .values({ userId: ctx.user.id, problemId })
                    .onConflictDoUpdate({
                        target: [problemRun.userId, problemRun.problemId],
                        set: { lastRunAt: new Date() },
                    });
            }
            if (cacheKey !== undefined) {
                const hit = await cachedRun(cacheKey);
                if (hit) return { ...hit, cached: true };
            }
            const result = await runOnJudge0(
                input.code,
                input.languageId,
                input.input,
            );
            if (cacheKey !== undefined) await cacheRun(cacheKey, result);
            return result;
        }),

    submitCode: protectedProcedure
        .input(
            z.object({
                problemId: z.number(),
                code: z.string(),
                languageId: z.string(),
            }),
        )
        .output(
            z.object({
                accepted: z.boolean(),
                attemptNumber: z.number(),
                score: z.number(),
                // Verdict only. No stdout/stderr (a program could echo the
                // hidden input) and no diff or distance (they reveal the
                // hidden expected output).
                status: judge0ResultSchema.shape.status,
                compileOutput: z.string().nullable(),
            }),
        )
        .mutation(async ({ ctx, input }) => {
            const { problemId, code, languageId } = input;
            const userId = ctx.user.id;

            const prevSubmissions = await db
                .select()
                .from(submission)
                .where(
                    and(
                        eq(submission.userId, userId),
                        eq(submission.problemId, problemId),
                    ),
                );

            const numSubmissions = prevSubmissions.length + 1;

            const graded = await gradeSubmission(problemId, code, languageId);
            const diff = diffStrings(graded.actual, graded.expected);
            const score = graded.accepted ? practicePoints(numSubmissions) : 0;
            const alreadySucceeded = prevSubmissions.some((ps) => ps.accepted);

            if (!alreadySucceeded) {
                await db.insert(submission).values({
                    problemId: graded.problem.id,
                    userId,
                    maxPoints: DEFAULT_MAX_POINTS,
                    points: score,
                    accepted: graded.accepted,
                    isStudentVisible: ctx.user.showSubmissionScores,
                    submittedCode: code,
                    attemptNumber: numSubmissions,
                    actedById: ctx.session.session.impersonatedBy ?? null,
                });
            }

            // Server log only; the expected output must not reach students.
            console.dir({
                userId,
                problemId,
                accepted: graded.accepted,
                distance: graded.distance,
                diff,
                output: graded.actual,
                expected: graded.expected,
                compileOutput: graded.result.compile_output,
            });

            return {
                accepted: graded.accepted,
                attemptNumber: numSubmissions,
                score,
                status: graded.result.status,
                compileOutput: graded.result.compile_output,
            };
        }),
});
export type AppRouter = typeof executeRouter;
