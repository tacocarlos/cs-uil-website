"use client";

import { loader } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";

/**
 * Points @monaco-editor/react at the monaco-editor package we bundle,
 * instead of its default CDN copy. Runs in the browser only: Monaco touches
 * `window` as soon as it loads.
 */
let configured: Promise<void> | undefined;

export function loadBundledMonaco(): Promise<void> {
    configured ??= (async () => {
        // The editor core and every language's syntax highlighting, without
        // monaco-editor's CSS/HTML/JSON/TypeScript language services: code
        // intelligence comes from the LSP gateway instead.
        const [monaco] = await Promise.all([
            import(
                // @ts-expect-error -- no type declarations for this entry;
                // it exports the same API as "monaco-editor".
                "monaco-editor/esm/vs/editor/edcore.main.js"
            ) as Promise<typeof Monaco>,
            // @ts-expect-error -- side effects only (registers languages).
            import("monaco-editor/esm/vs/basic-languages/monaco.contribution"),
        ]);
        (self as { MonacoEnvironment?: Monaco.Environment }).MonacoEnvironment =
            {
                // The only worker plain editing needs; Java, Python and C++
                // highlighting runs on the main thread, and language features
                // come from the LSP gateway.
                getWorker: () =>
                    new Worker(
                        new URL(
                            "monaco-editor/esm/vs/editor/editor.worker.js",
                            import.meta.url,
                        ),
                        { type: "module" },
                    ),
            };
        loader.config({ monaco });
    })().catch((error: unknown) => {
        // Let the next editor mount try again (e.g. after a network blip).
        configured = undefined;
        throw error;
    });
    return configured;
}
