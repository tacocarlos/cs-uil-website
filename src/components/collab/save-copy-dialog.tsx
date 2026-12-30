"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type * as Y from "yjs";
import { toast } from "sonner";
import { useSession } from "auth-client";
import { draftPrefix } from "~/components/problem-workspace/draft-prefix";
import { Button } from "~/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "~/components/ui/dialog";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import {
    copyTarget,
    saveBoardCopy,
    saveCodeCopy,
    snapshotRoom,
    type RoomCopy,
} from "./save-copy";

export type SaveCopyActions = ReturnType<typeof useSaveCopy>["actions"];

/**
 * Saving a copy of the room's work to the student's own editor: offered in
 * a dialog (from the members panel, after leaving, or when the room is
 * deleted), or saved straight away (the host's delete switch).
 */
export function useSaveCopy({
    doc,
    problem,
    allowed,
}: {
    /** The room's document; null until it's loaded. */
    doc: Y.Doc | null;
    problem: { id: number; name: string } | null;
    /** The room's rules let this member save a copy. */
    allowed: boolean;
}) {
    const router = useRouter();
    const { data: session } = useSession();
    const target = copyTarget(problem);
    const storagePrefix = draftPrefix(session, target.storagePrefix);
    const [offer, setOffer] = useState<{
        copy: RoomCopy;
        then?: () => void;
    } | null>(null);
    // The host is deleting the room (and chose about a copy already).
    const deleting = useRef(false);

    async function save(copy: RoomCopy, parts: { board: boolean }) {
        try {
            saveCodeCopy(storagePrefix, copy);
            if (parts.board) {
                await saveBoardCopy(storagePrefix, copy.board);
            }
            toast(`Saved a copy to ${target.label}.`, {
                action: {
                    label: "Open",
                    onClick: () => router.push(target.href),
                },
            });
        } catch {
            toast.error("Couldn't save a copy in this browser.");
        }
    }

    const actions = {
        allowed,
        /** Asks whether to save a copy, then runs `then` either way. */
        offer(then?: () => void) {
            const copy = allowed && doc ? snapshotRoom(doc) : null;
            if (!copy) return then?.();
            setOffer({ copy, then });
        },
        /** Saves a copy without asking. */
        async saveNow() {
            const copy = allowed && doc ? snapshotRoom(doc) : null;
            if (copy) await save(copy, { board: true });
        },
        markDeleting() {
            deleting.current = true;
        },
        isDeleting: () => deleting.current,
    };

    const dialog = offer && (
        <SaveCopyDialog
            copy={offer.copy}
            label={target.label}
            onClose={async (choice) => {
                if (choice) await save(offer.copy, choice);
                setOffer(null);
                offer.then?.();
            }}
        />
    );

    return { actions, dialog };
}

function SaveCopyDialog({
    copy,
    label,
    onClose,
}: {
    copy: RoomCopy;
    label: string;
    /** With what to save, or null for no copy. */
    onClose: (choice: { board: boolean } | null) => Promise<void>;
}) {
    const hasBoard = copy.board.length > 0;
    const [board, setBoard] = useState(hasBoard);
    const [saving, setSaving] = useState(false);

    async function close(choice: { board: boolean } | null) {
        setSaving(true);
        await onClose(choice);
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !saving) void close(null);
            }}
        >
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Save a copy to your editor?</DialogTitle>
                    <DialogDescription>
                        The room&apos;s code goes to {label}, replacing your
                        code there in the same language.
                    </DialogDescription>
                </DialogHeader>
                {hasBoard && (
                    <div className="flex items-center justify-between gap-4">
                        <Label
                            htmlFor="copy-board"
                            className="flex-col items-start gap-1"
                        >
                            <span>Include the whiteboard</span>
                            <span className="text-muted-foreground text-xs font-normal">
                                Replaces your drawing there.
                            </span>
                        </Label>
                        <Switch
                            id="copy-board"
                            checked={board}
                            onCheckedChange={setBoard}
                        />
                    </div>
                )}
                <DialogFooter>
                    <Button
                        variant="outline"
                        disabled={saving}
                        onClick={() => void close(null)}
                    >
                        No thanks
                    </Button>
                    <Button
                        disabled={saving}
                        onClick={() => void close({ board })}
                    >
                        {saving ? "Saving…" : "Save copy"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
