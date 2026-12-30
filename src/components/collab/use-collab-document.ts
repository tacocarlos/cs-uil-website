"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { editor } from "monaco-editor";
import { TRPCClientError } from "@trpc/client";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { api } from "~/trpc/react";
import { DEFAULT_LANGUAGE_ID } from "~/components/problem-workspace/languages";
import type { EditorDocument } from "~/components/problem-workspace/editor-document";
import { clearCarry, loadCarry, seedRoom } from "./room-carry";
import { createCollabCode, type CollabCode } from "./collab-code";
import { cursorStyles, hostFrom, peersFrom, type Peer } from "./presence";
import {
    announceSubmission,
    watchSubmissions,
    type SubmissionNotice,
} from "./room-submissions";
import { forgetCopies, localCopyName, rememberOpened } from "./local-copies";

/**
 * - connecting / reconnecting: talking to the gateway (edits still work and
 *   are kept in this browser)
 * - connected: in sync with teammates
 * - unavailable: the gateway isn't configured, or a teacher is viewing the
 *   site as this user
 * - removed, deleted, full, too-many: the room closed this connection
 */
export type CollabStatus =
    | "connecting"
    | "connected"
    | "reconnecting"
    | "unavailable"
    | "removed"
    | "deleted"
    | "full"
    | "too-many";

/** Close codes from the gateway that mean "don't come back" (collab.ts). */
const PERMANENT: Record<number, CollabStatus> = {
    4003: "removed",
    4004: "deleted",
    4005: "full",
    4006: "too-many",
};
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

type Me = { userId: string; name: string };

/**
 * A collaborative room's document (see collab-code.ts), shared through the
 * gateway and kept in this browser's IndexedDB, so reloads are instant and
 * offline edits merge when the connection comes back.
 *
 * Plugs into `useEditorCore` like the local document. Also returns who's
 * here, who has host control, and the room's submission notices.
 */
export function useCollabDocument(
    roomId: string,
    me: Me,
    /** The first language, if this user starts a new room as host. */
    initialLanguageId = DEFAULT_LANGUAGE_ID,
) {
    const [status, setStatus] = useState<CollabStatus>("connecting");
    const [languageId, setLanguageId] = useState<string | undefined>();
    const [peers, setPeers] = useState<Peer[]>([]);
    const [host, setHost] = useState<string | undefined>();
    const [loaded, setLoaded] = useState(false);
    const [submissions, setSubmissions] = useState<SubmissionNotice[]>([]);
    // For parts of the room beyond the code, like the whiteboard.
    const [shared, setShared] = useState<{
        doc: Y.Doc;
        awareness: Awareness;
    } | null>(null);

    const { mutateAsync: getConnection } =
        api.collab.getConnection.useMutation();
    const getConnectionRef = useRef(getConnection);
    getConnectionRef.current = getConnection;

    const codeRef = useRef<CollabCode | null>(null);
    const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
    const docRef = useRef<Y.Doc | null>(null);

    useEffect(() => {
        let cancelled = false;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;
        let attempt = 0;
        let synced = false;
        let carry = loadCarry(roomId);
        const doc = new Y.Doc();
        docRef.current = doc;
        const stopWatching = watchSubmissions(doc, setSubmissions);
        const cursors = document.createElement("style");
        document.head.append(cursors);
        const cleanups: (() => void)[] = [];

        void (async () => {
            // Browser-only modules (IndexedDB, Monaco, WebSocket).
            const [
                { WebsocketProvider },
                { IndexeddbPersistence },
                { MonacoBinding },
            ] = await Promise.all([
                import("y-websocket"),
                import("y-indexeddb"),
                import("y-monaco"),
            ]);
            if (cancelled) return;

            rememberOpened(roomId);
            const persistence = new IndexeddbPersistence(
                localCopyName(roomId),
                doc,
            );
            cleanups.push(() => void persistence.destroy());

            // Connects only once there's a token (below).
            let provider: InstanceType<typeof WebsocketProvider> | undefined;
            const awareness = new (
                await import("y-protocols/awareness")
            ).Awareness(doc);
            cleanups.push(() => awareness.destroy());
            awareness.setLocalStateField("user", {
                id: me.userId,
                name: me.name,
            });
            setShared({ doc, awareness });

            const code = createCollabCode(doc, (text) => {
                const instance = editorRef.current;
                const model = instance?.getModel();
                if (!instance || !model) return () => undefined;
                const binding = new MonacoBinding(
                    text,
                    model,
                    new Set([instance]),
                    awareness,
                );
                return () => binding.destroy();
            });
            codeRef.current = code;
            cleanups.push(() => {
                code.destroy();
                codeRef.current = null;
            });

            const refresh = () => {
                const states = awareness.getStates() as Map<
                    number,
                    Record<string, unknown>
                >;
                const currentHost = hostFrom(states);
                const isHost = currentHost === me.userId;
                // This user just started the room from their own work: it
                // goes in before any starter code would.
                if (carry && synced && isHost) {
                    seedRoom(doc, carry);
                    clearCarry(roomId);
                    carry = undefined;
                }
                code.update({ synced, isHost });
                code.initLanguage(initialLanguageId);
                setHost(currentHost);
                setPeers(peersFrom(states));
                setLanguageId(code.languageId());
                cursors.textContent = cursorStyles(states, doc.clientID);
            };
            awareness.on("change", refresh);
            doc.getMap("meta").observe(refresh);
            persistence.once("synced", () => {
                if (cancelled) return;
                setLoaded(true);
                refresh();
            });

            /** Stops for good, e.g. after being removed. */
            const end = (final: CollabStatus) => {
                clearTimeout(retryTimer);
                provider?.disconnect();
                setStatus(final);
                // Their copy goes too: they've lost access to the room.
                if (final === "removed" || final === "deleted") {
                    void persistence
                        .clearData()
                        .then(() => forgetCopies([roomId]));
                }
            };

            /** A fresh token: they only last a minute. */
            const connection = async () => {
                try {
                    return await getConnectionRef.current({ roomId });
                } catch (error) {
                    if (error instanceof TRPCClientError) {
                        const code = (
                            error.data as { code?: string } | undefined
                        )?.code;
                        if (code === "NOT_FOUND") return "denied" as const;
                        // A teacher viewing the site as a student.
                        if (code === "FORBIDDEN") return null;
                    }
                    return undefined; // offline, or the site is down: retry
                }
            };

            const reconnectLater = () => {
                const delay =
                    RETRY_DELAYS_MS[
                        Math.min(attempt, RETRY_DELAYS_MS.length - 1)
                    ]!;
                attempt++;
                retryTimer = setTimeout(() => void connect(), delay);
            };

            const connect = async () => {
                const conn = await connection();
                if (cancelled) return;
                if (conn === "denied") return end("removed");
                if (conn === null) return end("unavailable");
                if (conn === undefined) return reconnectLater();

                // The provider appends "/<room>" to its server URL.
                const serverUrl = conn.url.slice(0, conn.url.lastIndexOf("/"));
                if (!provider) {
                    provider = new WebsocketProvider(serverUrl, roomId, doc, {
                        connect: false,
                        awareness,
                        params: { token: conn.token },
                        // The gateway's "don't come back" codes.
                        shouldReconnect: (event) => !(event.code in PERMANENT),
                    });
                    const p = provider;
                    cleanups.push(() => p.destroy());
                    p.on("sync", (isSynced: boolean) => {
                        if (!isSynced || cancelled) return;
                        synced = true;
                        attempt = 0;
                        setStatus("connected");
                        refresh();
                    });
                    p.on("connection-close", (event) => {
                        // null: we closed it ourselves.
                        if (!event || cancelled) return;
                        const permanent = PERMANENT[event.code];
                        if (permanent) return end(permanent);
                        // Take over reconnecting, so each try has a fresh
                        // token (the provider would reuse the old one).
                        p.disconnect();
                        setStatus("reconnecting");
                        reconnectLater();
                    });
                } else {
                    provider.params = { token: conn.token };
                }
                provider.connect();
            };
            void connect();
        })();

        return () => {
            cancelled = true;
            clearTimeout(retryTimer);
            stopWatching();
            docRef.current = null;
            setSubmissions([]);
            setShared(null);
            for (const cleanup of cleanups.reverse()) cleanup();
            doc.destroy();
            cursors.remove();
        };
    }, [roomId, me.userId, me.name, initialLanguageId]);

    const isHost = host !== undefined && host === me.userId;

    const editorDocument: EditorDocument = useMemo(
        () => ({
            // Shown once the room has a language, from this browser's copy
            // or the gateway.
            isReady:
                languageId !== undefined && (loaded || status === "connected"),
            languageId: languageId ?? DEFAULT_LANGUAGE_ID,
            attach: (instance, id, starterCode) => {
                editorRef.current = instance;
                codeRef.current?.attach(id, starterCode);
            },
            switchLanguage: (id, starterCode) =>
                codeRef.current?.switchLanguage(id, starterCode),
            reset: (starterCode) => codeRef.current?.reset(starterCode),
        }),
        [languageId, loaded, status],
    );

    /** Tells everyone in the room about a submission (by id). */
    const announce = useCallback((id: string) => {
        if (docRef.current) announceSubmission(docRef.current, id);
    }, []);

    return {
        document: editorDocument,
        status,
        peers,
        host,
        isHost,
        submissions,
        announceSubmission: announce,
        /** The room's document and presence, once set up. */
        shared,
    };
}
