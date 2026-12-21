"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { CodeEditor } from "~/components/problem-workspace/code-editor";
import {
    LanguageSelect,
    ResetCodeButton,
    RunButton,
    SubmitButton,
} from "~/components/problem-workspace/editor-controls";
import { EditorOptionsMenu } from "~/components/problem-workspace/editor-options-menu";
import { IOPanel } from "~/components/problem-workspace/io-panel";
import {
    EditorPane,
    ProblemSidebar,
    ProblemWorkspace,
} from "~/components/problem-workspace/layout";
import ProblemStatement from "~/components/problem-workspace/problem-statement";
import { useEditorCore } from "~/components/problem-workspace/use-code-editor";
import { useRunCode } from "~/components/problem-workspace/use-run-code";
import { useTestIO } from "~/components/problem-workspace/use-test-io";
import { RoomPresence } from "~/components/collab/room-presence";
import { RoomSubmissions } from "~/components/collab/room-submissions-list";
import { useSaveCopy } from "~/components/collab/save-copy-dialog";
import {
    LazyWhiteboard,
    WHITEBOARD_KEY,
} from "~/components/whiteboard/lazy-whiteboard";
import {
    type CollabStatus,
    useCollabDocument,
} from "~/components/collab/use-collab-document";
import {
    describeSubmission,
    freshNotices,
} from "~/components/collab/room-submissions";
import { permissions } from "~/lib/collab/rulesets";
import type { Problem } from "~/server/db/schema/types";
import { api, type RouterOutputs } from "~/trpc/react";
import { Centered } from "./room-page";

type Room = RouterOutputs["collab"]["get"];
type RoomSubmission = RouterOutputs["collab"]["getSubmission"];

/** Why the room closed this connection, for good. */
const ENDED: Partial<Record<CollabStatus, string>> = {
    removed: "You're no longer in this room.",
    deleted: "This room was deleted.",
    full: "This room is full.",
    "too-many": "You have too many rooms open. Close one and reload.",
};

/**
 * A room's shared editor. The code is shared (with teammates' cursors); test
 * input and output stay on each student's device.
 */
export default function RoomWorkspace({
    room,
    me,
    problem,
}: {
    room: Room;
    me: { userId: string; name: string };
    problem: Problem | null;
}) {
    const collab = useCollabDocument(room.id, me);
    // Sandbox rooms offer the languages with code intelligence, like the
    // sandbox page.
    const codeEditor = useEditorCore(
        collab.document,
        problem ? undefined : { lspOnly: true },
        { lsp: room.rules.codeIntelligence },
    );
    const io = useTestIO(`room-${room.id}`, problem?.defaultInputFile ?? "");
    const { run, isRunning } = useRunCode(codeEditor, io, {
        problemId: problem?.id,
        roomId: room.id,
    });
    // From live host control, not the possibly stale database copy.
    const can = permissions(room.rules, collab.isHost);
    const copies = useSaveCopy({
        doc: collab.shared?.doc ?? null,
        // A problem room is named after its problem.
        problem: problem ? { id: problem.id, name: room.name } : null,
        allowed: can.saveCopy,
    });
    // The room was deleted while they were in it: offer to keep the work
    // (unless they deleted it themselves, and chose then).
    const copyActions = useRef(copies.actions);
    copyActions.current = copies.actions;
    useEffect(() => {
        if (collab.status === "deleted" && !copyActions.current.isDeleting()) {
            copyActions.current.offer();
        }
    }, [collab.status]);

    const utils = api.useUtils();

    const submitMutation = api.collab.submit.useMutation({
        // Everyone (this browser included) sees the result through the notice.
        onSuccess: (data) => collab.announceSubmission(data.id),
        onError: (error) => toast.error(error.message),
    });
    function submit() {
        const code = codeEditor.getCode();
        if (code === null) return;
        toast("Submitting for the room...");
        submitMutation.mutate({
            roomId: room.id,
            code,
            languageId: codeEditor.language.id,
        });
    }

    // Shows each new room submission in this member's output tab.
    const showSubmission = (s: RoomSubmission) => {
        io.showOutput({
            stdout: describeSubmission(s),
            stderr: s.compileOutput,
        });
        toast(
            s.accepted ? "Room submission accepted" : "Room submission denied",
        );
        // It may count for this member, too.
        void utils.submission.invalidate();
    };
    const showSubmissionRef = useRef(showSubmission);
    showSubmissionRef.current = showSubmission;
    const seenSubmissions = useRef(new Set<string>());
    useEffect(() => {
        for (const notice of freshNotices(
            collab.submissions,
            seenSubmissions.current,
        )) {
            utils.collab.getSubmission
                .fetch({ roomId: room.id, submissionId: notice.id })
                .then((s) => showSubmissionRef.current(s))
                .catch(() => undefined); // not a real submission in this room
        }
        // The Submissions tab, too.
        if (collab.submissions.length > 0) {
            void utils.collab.listSubmissions.invalidate({ roomId: room.id });
        }
    }, [collab.submissions, room.id, utils]);

    // Someone new is here (they just accepted an invite): show them.
    const known = new Set(room.members.map((m) => m.userId));
    const newcomer = collab.peers.some((p) => !known.has(p.userId));
    useEffect(() => {
        if (newcomer) void utils.collab.get.invalidate({ roomId: room.id });
    }, [newcomer, room.id, utils]);

    const ended = ENDED[collab.status];
    useEffect(() => {
        if (ended) void utils.collab.listMine.invalidate();
    }, [ended, utils]);

    if (ended) {
        return (
            <Centered>
                <p>{ended}</p>
                <Button asChild variant="outline">
                    <Link href="/rooms">Your rooms</Link>
                </Button>
                {copies.dialog}
            </Centered>
        );
    }

    const editorPane = (
        <EditorPane
            toolbar={
                <>
                    <div className="flex items-center gap-3">
                        <h1 className="max-w-48 truncate text-sm font-semibold">
                            {room.name}
                        </h1>
                        <span className="text-border">|</span>
                        <LanguageSelect
                            editor={codeEditor}
                            lockedReason={
                                can.changeLanguage
                                    ? undefined
                                    : "Only the host can change the language"
                            }
                        />
                    </div>
                    <RoomPresence
                        room={room}
                        me={me.userId}
                        peers={collab.peers}
                        host={collab.host}
                        status={collab.status}
                        can={can}
                        copies={copies.actions}
                    />
                    <EditorOptionsMenu editor={codeEditor} />
                    {can.resetCode && <ResetCodeButton editor={codeEditor} />}
                </>
            }
            editor={<CodeEditor editor={codeEditor} />}
            io={
                <IOPanel
                    io={io}
                    inputLabel="Input"
                    showResetInput={!!problem}
                />
            }
            outputVersion={io.outputVersion}
            whiteboard={(visible) =>
                collab.shared ? (
                    <LazyWhiteboard
                        elements={collab.shared.doc.getMap(WHITEBOARD_KEY)}
                        awareness={collab.shared.awareness}
                        visible={visible}
                    />
                ) : null
            }
            footer={
                <>
                    {can.run && <RunButton onRun={run} isRunning={isRunning} />}
                    {problem && can.submit && (
                        <SubmitButton
                            onSubmit={submit}
                            isSubmitting={submitMutation.isPending}
                        />
                    )}
                    <p className="text-muted-foreground text-xs">
                        {problem && !can.submit
                            ? "The host submits for everyone connected. "
                            : ""}
                        Your test input stays on your device
                    </p>
                </>
            }
        />
    );

    return (
        <div className="flex h-dvh w-full flex-col pt-16 md:pt-[10vh]">
            {problem ? (
                <ProblemWorkspace
                    sidebar={
                        <ProblemSidebar
                            tabs={[
                                {
                                    value: "problem-statement",
                                    label: "Description",
                                    className: "prose max-w-none",
                                    content: (
                                        <ProblemStatement problem={problem} />
                                    ),
                                },
                                {
                                    value: "room-submissions",
                                    label: "Submissions",
                                    content: (
                                        <RoomSubmissions roomId={room.id} />
                                    ),
                                },
                            ]}
                        />
                    }
                >
                    {editorPane}
                </ProblemWorkspace>
            ) : (
                editorPane
            )}
            {copies.dialog}
        </div>
    );
}
