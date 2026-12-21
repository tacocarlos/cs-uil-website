import { api } from "~/trpc/react";
import { useProblemProgress } from "~/components/resources/problem/use-problem-progress";

/**
 * The problem list and the student's progress, for the dashboard's
 * progress and suggestion sections. Shares both cached requests with
 * Attempted Problems.
 */
export function useTopicData() {
    const progress = useProblemProgress();
    const problems = api.problem.getMinimalProblems.useQuery(undefined, {
        staleTime: 60 * 60 * 1000,
    });
    return {
        progress: progress.data,
        problems: problems.data,
        loading: progress.isPending || problems.isPending,
        failed: progress.isError || problems.isError,
    };
}
