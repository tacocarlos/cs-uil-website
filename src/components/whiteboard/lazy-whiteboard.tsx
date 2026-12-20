"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import * as Y from "yjs";
import type { SyncedElement } from "./whiteboard-sync";

/** Where a board's elements live in its Yjs document. */
export const WHITEBOARD_KEY = "whiteboard";

function Loading() {
    return (
        <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
            Loading whiteboard…
        </div>
    );
}

/**
 * The whiteboard, loaded (it's large) only when first shown, and only in
 * the browser.
 */
export const LazyWhiteboard = dynamic(() => import("./whiteboard"), {
    ssr: false,
    loading: Loading,
});

/**
 * A whiteboard kept only in this browser (IndexedDB), e.g. for scratch work
 * on a practice problem. Null until it's loaded.
 */
export function useLocalWhiteboard(name: string): Y.Map<SyncedElement> | null {
    const [map, setMap] = useState<Y.Map<SyncedElement> | null>(null);
    useEffect(() => {
        let cancelled = false;
        const doc = new Y.Doc();
        let persistence: { destroy: () => Promise<void> } | undefined;
        void import("y-indexeddb").then(({ IndexeddbPersistence }) => {
            if (cancelled) return;
            const p = new IndexeddbPersistence(`whiteboard-${name}`, doc);
            persistence = p;
            p.once("synced", () => {
                if (!cancelled) setMap(doc.getMap(WHITEBOARD_KEY));
            });
        });
        return () => {
            cancelled = true;
            setMap(null);
            void persistence?.destroy();
            doc.destroy();
        };
    }, [name]);
    return map;
}

/** The local whiteboard, or a loading message until it's ready. */
export function LocalWhiteboard({
    name,
    visible,
}: {
    name: string;
    visible: boolean;
}) {
    const elements = useLocalWhiteboard(name);
    if (!elements) return <Loading />;
    return <LazyWhiteboard elements={elements} visible={visible} />;
}
