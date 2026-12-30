"use client";

import { useSession } from "auth-client";
import { StartRoomButton } from "~/components/collab/start-room-button";
import { LocalWhiteboard } from "~/components/whiteboard/lazy-whiteboard";
import { CodeEditor } from "~/components/problem-workspace/code-editor";
import {
    LanguageSelect,
    ResetCodeButton,
    RunButton,
} from "~/components/problem-workspace/editor-controls";
import { draftPrefix } from "~/components/problem-workspace/draft-prefix";
import { EditorOptionsMenu } from "~/components/problem-workspace/editor-options-menu";
import { IOPanel } from "~/components/problem-workspace/io-panel";
import { EditorPane } from "~/components/problem-workspace/layout";
import { useCodeEditor } from "~/components/problem-workspace/use-code-editor";
import { useRunCode } from "~/components/problem-workspace/use-run-code";
import { useTestIO } from "~/components/problem-workspace/use-test-io";

/**
 * A scratch editor for quick experiments: one file, stdin in, stdout/stderr
 * out, in the languages that have code intelligence, plus a whiteboard.
 * Code, input, and drawings are saved in this browser only; signed-in
 * students can take them into a room.
 */
export default function SandboxPage() {
    const { data: session, isPending } = useSession();
    // Whose drafts to show depends on the session.
    if (isPending) return <div className="h-dvh" />;
    const storagePrefix = draftPrefix(session, "sandbox");
    return (
        <Sandbox
            key={storagePrefix}
            storagePrefix={storagePrefix}
            signedIn={!!session}
        />
    );
}

function Sandbox({
    storagePrefix,
    signedIn,
}: {
    storagePrefix: string;
    signedIn: boolean;
}) {
    const codeEditor = useCodeEditor(storagePrefix, { lspOnly: true });
    const io = useTestIO(storagePrefix, "");
    const { run, isRunning } = useRunCode(codeEditor, io);

    return (
        <div className="flex h-dvh w-full flex-col pt-16 md:pt-[10vh]">
            <EditorPane
                toolbar={
                    <>
                        <div className="flex items-center gap-3">
                            <h1 className="text-sm font-semibold">Sandbox</h1>
                            <span className="text-border">|</span>
                            <LanguageSelect editor={codeEditor} />
                        </div>
                        <EditorOptionsMenu editor={codeEditor} />
                        {signedIn && (
                            <StartRoomButton
                                editor={codeEditor}
                                boardName={storagePrefix}
                            />
                        )}
                        <ResetCodeButton editor={codeEditor} />
                    </>
                }
                editor={<CodeEditor editor={codeEditor} />}
                io={
                    <IOPanel
                        io={io}
                        inputLabel="Input"
                        showResetInput={false}
                    />
                }
                outputVersion={io.outputVersion}
                whiteboard={(visible) => (
                    <LocalWhiteboard name={storagePrefix} visible={visible} />
                )}
                footer={
                    <>
                        <RunButton onRun={run} isRunning={isRunning} />
                        <p className="text-muted-foreground text-xs">
                            Saved in this browser only
                        </p>
                    </>
                }
            />
        </div>
    );
}
