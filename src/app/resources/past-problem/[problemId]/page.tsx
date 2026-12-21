import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAppProblem } from "~/lib/api/lunaghs";
import { WorkspaceSkeleton } from "~/components/problem-workspace/workspace-skeleton";
import PageCore from "./page-core";

/** Waits on the problems API, so it streams in after the skeleton. */
async function ProblemWorkspaceLoader({ id }: { id: number }) {
    const problem = await getAppProblem(id);
    if (!problem) redirect("/resources/past-problem/");
    return <PageCore problem={problem} />;
}

export default async function Page({
    params,
}: {
    params: Promise<{ problemId: string }>;
}) {
    const { problemId } = await params;
    const id = parseInt(problemId, 10);

    if (isNaN(id)) {
        redirect("/resources/past-problem/");
    }

    return (
        // Keyed so moving between problems shows the skeleton again.
        <Suspense key={id} fallback={<WorkspaceSkeleton />}>
            <ProblemWorkspaceLoader id={id} />
        </Suspense>
    );
}
