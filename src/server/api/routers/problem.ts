import z from "zod";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
    getAllMinimalProblems,
    getProblemById as API_getProblemById,
    getProblemMarkdown,
    fetchUrlContent,
    filenameFromUrl,
    toPublicProblem,
} from "~/lib/api/lunaghs";

export const problemRouter = createTRPCRouter({
    /** Lightweight list — only id, name, number, competitionId. Use this in
     *  client components instead of calling getAllMinimalProblems() directly,
     *  which would fire from the browser and hit CORS. */
    getMinimalProblems: publicProcedure.query(async () => {
        return getAllMinimalProblems();
    }),

    /** Without the reference solution or hidden test URLs. */
    getProblemById: publicProcedure
        .input(z.object({ id: z.number().int() }))
        .query(async ({ input }) => {
            const problem = await API_getProblemById(input.id);
            return {
                success: problem !== null,
                problem: problem ? toPublicProblem(problem) : null,
            };
        }),

    /** Fetches markdown + sample I/O for a single problem. Used by the
     *  Past Problems preview and the contest problem picker; runs
     *  server-side to avoid CORS. */
    getProblemPreview: publicProcedure
        .input(z.object({ id: z.number().int() }))
        .query(async ({ input }) => {
            const [problem, markdown] = await Promise.all([
                API_getProblemById(input.id),
                getProblemMarkdown(input.id),
            ]);
            if (!problem) return null;
            const [sampleInput, sampleOutput] = await Promise.all([
                fetchUrlContent(problem.studentDataUrl),
                fetchUrlContent(problem.studentOutputUrl),
            ]);
            return {
                markdown: markdown ?? "",
                sampleInput: sampleInput || null,
                sampleOutput: sampleOutput || null,
                inputFileName: filenameFromUrl(problem.studentDataUrl),
            };
        }),
});
