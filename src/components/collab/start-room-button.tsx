"use client";

import { Users } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { CodeEditorState } from "~/components/problem-workspace/use-code-editor";
import { readLocalBoard, type RoomCarry } from "./room-carry";
import { StartRoomDialog } from "./start-room-dialog";

/**
 * The code in `editor` and the local whiteboard called `boardName`, for a
 * room to start with.
 */
export function currentWorkOf(editor: CodeEditorState, boardName: string) {
    return async (): Promise<RoomCarry | null> => {
        const code = editor.getCode();
        if (code === null) return null;
        return {
            languageId: editor.language.id,
            code,
            board: await readLocalBoard(boardName),
        };
    };
}

/**
 * Starts a room (for a problem, or a sandbox room without one) after
 * choosing its rules, optionally with the page's code and whiteboard, and
 * opens it.
 */
export function StartRoomButton({
    problemId,
    editor,
    boardName,
}: {
    problemId?: number;
    editor: CodeEditorState;
    /** The page's local whiteboard (see LocalWhiteboard). */
    boardName: string;
}) {
    return (
        <StartRoomDialog
            problemId={problemId}
            currentWork={currentWorkOf(editor, boardName)}
        >
            <Button
                variant="outline"
                size="sm"
                title={
                    problemId === undefined
                        ? "Write code together with teammates you invite"
                        : "Solve this problem together with teammates you invite"
                }
            >
                <Users className="h-4 w-4" />
                Start a room
            </Button>
        </StartRoomDialog>
    );
}
