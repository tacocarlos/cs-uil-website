"use client";

import { toast } from "sonner";
import { useSession } from "auth-client";
import { api } from "~/trpc/react";
import type { Problem } from "~/server/db/schema/types";
import { CodeEditor } from "~/components/problem-workspace/code-editor";
import {
    LanguageSelect,
    ResetCodeButton,
    RunButton,
    SubmitButton,
} from "~/components/problem-workspace/editor-controls";
import { draftPrefix } from "~/components/problem-workspace/draft-prefix";
import { EditorOptionsMenu } from "~/components/problem-workspace/editor-options-menu";
import { IOPanel } from "~/components/problem-workspace/io-panel";
import {
    EditorPane,
    ProblemSidebar,
    ProblemWorkspace,
} from "~/components/problem-workspace/layout";
import ProblemStatement from "~/components/problem-workspace/problem-statement";
import { useCodeEditor } from "~/components/problem-workspace/use-code-editor";
import { useRunCode } from "~/components/problem-workspace/use-run-code";
import { useTestIO } from "~/components/problem-workspace/use-test-io";
import { StartRoomButton } from "~/components/collab/start-room-button";
import PastSubmissions from "./components/past-submissions";
import { LocalWhiteboard } from "~/components/whiteboard/lazy-whiteboard";
import { WorkspaceSkeleton } from "~/components/problem-workspace/workspace-skeleton";

export default function PageCore({ problem }: { problem: Problem }) {
    const { data: session, isPending } = useSession();
    // The session starts empty while it loads; that isn't signed out.
    if (isPending) return <WorkspaceSkeleton />;
    if (session === null) return null;
    const storagePrefix = draftPrefix(session, `problem-${problem.id}`);
    // Keyed: the editor reads its drafts once, when it mounts.
    return (
        <Workspace
            key={storagePrefix}
            problem={problem}
            storagePrefix={storagePrefix}
        />
    );
}

function Workspace({
    problem,
    storagePrefix,
}: {
    problem: Problem;
    storagePrefix: string;
}) {
    const codeEditor = useCodeEditor(storagePrefix);
    const io = useTestIO(storagePrefix, problem.defaultInputFile ?? "");
    const { run, isRunning } = useRunCode(codeEditor, io, {
        problemId: problem.id,
    });

    const utils = api.useUtils();

    const { data: pastSubmissions } =
        api.submission.getProblemSubmissions.useQuery({
            problemId: problem.id,
        });
    const solved = pastSubmissions?.at(0)?.accepted ?? false;

    const submitMutation = api.execute.submitCode.useMutation({
        onSuccess: async (data) => {
            await utils.submission.invalidate();
            toast(
                `Submitted Code - ${data.accepted ? "Solution Accepted" : "Solution Denied"}`,
            );
        },
    });

    function submit() {
        const code = codeEditor.getCode();
        if (code === null) return;
        toast("Submitting solution...");
        submitMutation.mutate({
            problemId: problem.id,
            code,
            languageId: codeEditor.language.id,
        });
    }

    return (
        <div className="flex h-dvh w-full flex-col pt-16 md:pt-[10vh]">
            <ProblemWorkspace
                sidebar={
                    <ProblemSidebar
                        tabs={[
                            {
                                value: "problem-statement",
                                label: "Description",
                                className: "prose max-w-none",
                                content: (
                                    <ProblemStatement
                                        problem={problem}
                                        showTopics
                                    />
                                ),
                            },
                            {
                                value: "past-submissions",
                                label: "Submissions",
                                content: (
                                    <PastSubmissions
                                        submissions={pastSubmissions ?? []}
                                    />
                                ),
                            },
                        ]}
                    />
                }
            >
                <EditorPane
                    toolbar={
                        <>
                            <LanguageSelect editor={codeEditor} />
                            <EditorOptionsMenu editor={codeEditor} />
                            <StartRoomButton
                                problemId={problem.id}
                                editor={codeEditor}
                                boardName={storagePrefix}
                            />
                            <ResetCodeButton editor={codeEditor} />
                        </>
                    }
                    editor={<CodeEditor editor={codeEditor} />}
                    io={<IOPanel io={io} />}
                    outputVersion={io.outputVersion}
                    whiteboard={(visible) => (
                        <LocalWhiteboard
                            name={storagePrefix}
                            visible={visible}
                        />
                    )}
                    footer={
                        <>
                            <RunButton onRun={run} isRunning={isRunning} />
                            <SubmitButton
                                onSubmit={submit}
                                isSubmitting={submitMutation.isPending}
                                disabledReason={solved ? "Solved" : undefined}
                            />
                        </>
                    }
                />
            </ProblemWorkspace>
        </div>
    );
}
