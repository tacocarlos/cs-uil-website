import { useEffect } from "react";
import { api } from "~/trpc/react";

/** Statements and samples rarely change; the server caches them an hour. */
const PREVIEW_STALE_TIME = 30 * 60 * 1000;

/** A problem's statement and sample I/O, for its preview dialog. */
export function useProblemPreview(id: number, enabled = true) {
    return api.problem.getProblemPreview.useQuery(
        { id },
        { enabled, staleTime: PREVIEW_STALE_TIME },
    );
}

/**
 * Loads the previews of the problems on screen ahead of time, so opening
 * one is instant. Already-loaded previews aren't fetched again.
 */
export function usePrefetchPreviews(ids: readonly number[]) {
    const utils = api.useUtils();
    const key = ids.join(",");
    useEffect(() => {
        for (const id of key ? key.split(",").map(Number) : []) {
            void utils.problem.getProblemPreview.prefetch(
                { id },
                { staleTime: PREVIEW_STALE_TIME },
            );
        }
    }, [key, utils]);
}
