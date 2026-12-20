"use client";

import "@excalidraw/excalidraw/index.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import type * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import {
    CaptureUpdateAction,
    Excalidraw,
    MainMenu,
    newElementWith,
    reconcileElements,
} from "@excalidraw/excalidraw";
import type {
    Collaborator,
    ExcalidrawImperativeAPI,
    SocketId,
} from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import { boardPointersFrom } from "~/components/collab/presence";
import {
    createWhiteboardSync,
    isAllowed,
    LOCAL_ORIGIN,
    type SyncedElement,
} from "./whiteboard-sync";

declare global {
    interface Window {
        EXCALIDRAW_ASSET_PATH?: string | string[];
    }
}
// Fonts come from this site (copied by scripts/copy-excalidraw-assets.mjs),
// not a public CDN.
window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";

/** How often this tab's pointer is shared, at most. */
const POINTER_INTERVAL_MS = 60;

/**
 * An Excalidraw board whose elements live in `elements`: a room's shared
 * document (with teammates' pointers from `awareness`), or a document kept
 * only in this browser. Images and embeds are turned off.
 */
export default function Whiteboard({
    elements: map,
    awareness,
    visible,
}: {
    elements: Y.Map<SyncedElement>;
    /** In a room: shares this tab's pointer and shows teammates'. */
    awareness?: Awareness;
    /** Whether the board is on screen (it stays mounted when hidden). */
    visible: boolean;
}) {
    const { resolvedTheme } = useTheme();
    const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
    const sync = useMemo(
        () =>
            createWhiteboardSync(
                map as unknown as Y.Map<OrderedExcalidrawElement>,
            ),
        [map],
    );

    // What's saved so far. Applying it after mounting isn't enough:
    // Excalidraw finishes starting up after handing over its API, and then
    // replaces the scene with its initial data.
    const [initialData] = useState(() => ({ elements: sync.remote() }));

    // Teammates' changes (and this browser's saved copy) onto the board.
    useEffect(() => {
        if (!api) return;
        const apply = () =>
            api.updateScene({
                elements: reconcileElements(
                    api.getSceneElementsIncludingDeleted(),
                    sync.remote() as RemoteExcalidrawElement[],
                    api.getAppState(),
                ),
                captureUpdate: CaptureUpdateAction.NEVER,
            });
        apply();
        const observer = (_: unknown, transaction: Y.Transaction) => {
            if (transaction.origin !== LOCAL_ORIGIN) apply();
        };
        map.observe(observer);
        return () => map.unobserve(observer);
    }, [api, map, sync]);

    // Teammates' pointers.
    useEffect(() => {
        if (!api || !awareness) return;
        const show = () => {
            const collaborators = new Map<SocketId, Collaborator>();
            for (const [id, p] of boardPointersFrom(
                awareness.getStates() as Map<number, Record<string, unknown>>,
                awareness.clientID,
            )) {
                collaborators.set(id as SocketId, {
                    username: p.name,
                    color: { background: p.color, stroke: p.color },
                    pointer: { ...p.pointer, tool: "pointer" },
                });
            }
            api.updateScene({ collaborators });
        };
        show();
        awareness.on("change", show);
        return () => awareness.off("change", show);
    }, [api, awareness]);

    // This tab's pointer, a few times a second at most.
    const pointerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const nextPointer = useRef<{ x: number; y: number } | null>(null);
    const sharePointer = (pointer: { x: number; y: number } | null) => {
        if (!awareness) return;
        nextPointer.current = pointer;
        if (pointer === null) {
            clearTimeout(pointerTimer.current);
            pointerTimer.current = undefined;
            awareness.setLocalStateField("boardPointer", null);
            return;
        }
        pointerTimer.current ??= setTimeout(() => {
            pointerTimer.current = undefined;
            awareness.setLocalStateField("boardPointer", nextPointer.current);
        }, POINTER_INTERVAL_MS);
    };
    const sharePointerRef = useRef(sharePointer);
    sharePointerRef.current = sharePointer;

    // Off screen: hide this pointer, and re-measure when shown again.
    useEffect(() => {
        if (visible) api?.refresh();
        else sharePointerRef.current(null);
    }, [visible, api]);
    useEffect(() => () => sharePointerRef.current(null), []);

    return (
        <div
            className="h-full w-full"
            onPointerLeave={() => sharePointer(null)}
        >
            <Excalidraw
                excalidrawAPI={setApi}
                initialData={initialData}
                theme={resolvedTheme === "dark" ? "dark" : "light"}
                isCollaborating={!!awareness}
                onPointerUpdate={({ pointer }) =>
                    sharePointer({ x: pointer.x, y: pointer.y })
                }
                onChange={(elements) => {
                    if (elements.some((e) => !e.isDeleted && !isAllowed(e))) {
                        // Pasted or dropped: take it back out.
                        api?.updateScene({
                            elements: elements.map((e) =>
                                e.isDeleted || isAllowed(e)
                                    ? e
                                    : newElementWith(e, { isDeleted: true }),
                            ),
                            captureUpdate: CaptureUpdateAction.NEVER,
                        });
                        toast(
                            "Images and embeds aren't supported on the whiteboard yet.",
                        );
                        return;
                    }
                    sync.push(elements);
                }}
                UIOptions={{
                    tools: { image: false },
                    canvasActions: {
                        loadScene: false,
                        saveToActiveFile: false,
                        export: false,
                        toggleTheme: null,
                        saveAsImage: true,
                    },
                }}
            >
                <MainMenu>
                    <MainMenu.DefaultItems.SaveAsImage />
                    <MainMenu.DefaultItems.ChangeCanvasBackground />
                    <MainMenu.DefaultItems.ClearCanvas />
                    <MainMenu.DefaultItems.Help />
                </MainMenu>
            </Excalidraw>
        </div>
    );
}
