import { useEffect, useRef, useState } from "react";
import type { Monaco } from "@monaco-editor/react";
import type { editor, IDisposable } from "monaco-editor";
import { toast } from "sonner";
import { api } from "~/trpc/react";
import { lspTargetFor } from "~/lib/lsp/servers";
import { languageFamily, type LanguageConfig } from "../languages";
import { onNextActivity } from "./activity";
import { exposeLspDebug } from "./debug";
import { bindLspToMonaco } from "./monaco-lsp";
import { CLOSE_IDLE, connectLsp, type LspClient } from "./lsp-client";

/**
 * - off: no language server for this language, the gateway isn't configured,
 *   or the user isn't signed in
 * - connecting: starting the language server (Java can take a few seconds)
 * - ready: code intelligence is on
 * - paused: the gateway closed the session after inactivity; reconnects the
 *   next time the user types or clicks into the editor
 * - unavailable: couldn't connect, or lost the connection and couldn't get
 *   it back; syntax highlighting only
 */
// Waits before each reconnect after a lost connection (e.g. the gateway
// restarting for a deploy). Once they run out, the editor gives up.
const RECONNECT_DELAYS_MS = [1_000, 3_000, 10_000, 30_000];
// A connection that lasted this long earns a fresh set of reconnects, while
// a server that crashes right after starting still runs out of them.
const STABLE_CONNECTION_MS = 60_000;

export type LspStatus =
    | "off"
    | "connecting"
    | "ready"
    | "paused"
    | "unavailable";

/**
 * Connects the editor to a language server for the current language, and
 * reconnects when the language changes. After an idle timeout it pauses and
 * reconnects on the user's next activity. A lost connection is retried with
 * backoff; if that fails too, it degrades to plain syntax highlighting with a
 * toast. The editor itself keeps working
 * throughout.
 */
export function useLsp(
    codeEditor: editor.IStandaloneCodeEditor | null,
    monaco: Monaco | null,
    language: LanguageConfig,
    enabled = true,
): LspStatus {
    const [status, setStatus] = useState<LspStatus>("off");
    // Bumped to reconnect after an idle pause; re-runs the effect below.
    const [resumeCount, setResumeCount] = useState(0);
    const { mutateAsync: getSession } = api.lsp.getSession.useMutation();
    // Keep the effect keyed on the language only; the mutation function's
    // identity isn't meaningful.
    const getSessionRef = useRef(getSession);
    getSessionRef.current = getSession;
    // Reconnects used since the last stable connection, and when the current
    // connection became ready. Refs, so they survive the effect re-running.
    const reconnectAttempt = useRef(0);
    const readyAt = useRef(0);

    // A new language starts with a full set of reconnects. Declared before
    // the connect effect so it runs first.
    useEffect(() => {
        reconnectAttempt.current = 0;
    }, [language.id]);

    useEffect(() => {
        const family = languageFamily(language.name);
        const target = lspTargetFor(family);
        if (!enabled || !codeEditor || !monaco || !target) {
            setStatus("off");
            return;
        }

        let cancelled = false;
        let client: LspClient | undefined;
        let binding: IDisposable | undefined;
        let waitingForActivity: IDisposable | undefined;
        let removeDebug: (() => void) | undefined;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;

        const degrade = (title: string, description: string) => {
            removeDebug?.();
            binding?.dispose();
            binding = undefined;
            if (cancelled) return;
            setStatus("unavailable");
            toast.warning(title, { description });
        };

        // The gateway frees idle sessions (a Java server holds hundreds of MB),
        // so don't reconnect right away: wait until the user is back.
        const pause = () => {
            removeDebug?.();
            binding?.dispose();
            binding = undefined;
            if (cancelled) return;
            setStatus("paused");
            waitingForActivity = onNextActivity(codeEditor, () =>
                setResumeCount((n) => n + 1),
            );
        };

        // Lost the connection, or failed while getting it back: try again
        // after a delay, and degrade once the delays run out.
        const reconnect = (title: string, description: string) => {
            const delay = RECONNECT_DELAYS_MS[reconnectAttempt.current];
            if (delay === undefined) return degrade(title, description);
            removeDebug?.();
            binding?.dispose();
            binding = undefined;
            if (cancelled) return;
            reconnectAttempt.current += 1;
            setStatus("connecting");
            retryTimer = setTimeout(() => setResumeCount((n) => n + 1), delay);
        };
        const reconnecting = reconnectAttempt.current > 0;

        setStatus("connecting");
        void (async () => {
            let session: Awaited<ReturnType<typeof getSession>>;
            try {
                session = await getSessionRef.current({
                    server: target.server,
                });
            } catch {
                (reconnecting ? reconnect : degrade)(
                    `Code intelligence unavailable for ${family}`,
                    "Couldn't reach the server. Syntax highlighting still works.",
                );
                return;
            }
            if (cancelled) return;
            // Not configured, or not signed in: quietly run without LSP.
            if (!session) {
                setStatus("off");
                return;
            }

            try {
                client = await connectLsp({
                    ...session,
                    target,
                    onUnexpectedClose: (code) => {
                        if (code === CLOSE_IDLE) return pause();
                        if (
                            Date.now() - readyAt.current >=
                            STABLE_CONNECTION_MS
                        )
                            reconnectAttempt.current = 0;
                        reconnect(
                            `${family} code intelligence disconnected`,
                            "Lost the connection to the language server. Syntax highlighting still works.",
                        );
                    },
                });
            } catch {
                (reconnecting ? reconnect : degrade)(
                    `Code intelligence unavailable for ${family}`,
                    "Couldn't connect to the language server. Syntax highlighting still works.",
                );
                return;
            }

            if (cancelled) {
                void client.dispose();
                return;
            }
            binding = bindLspToMonaco(
                monaco,
                codeEditor,
                client,
                language.monacoLang,
            );
            // Next.js inlines NODE_ENV, so this is stripped from production.
            if (process.env.NODE_ENV === "development") {
                removeDebug = exposeLspDebug(client);
            }
            readyAt.current = Date.now();
            setStatus("ready");
        })();

        return () => {
            cancelled = true;
            clearTimeout(retryTimer);
            removeDebug?.();
            waitingForActivity?.dispose();
            binding?.dispose();
            void client?.dispose();
        };
    }, [
        codeEditor,
        monaco,
        language.id,
        language.name,
        language.monacoLang,
        resumeCount,
        enabled,
    ]);

    return status;
}
