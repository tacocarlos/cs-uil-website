import { useMemo, useRef } from "react";
import { DEFAULT_LANGUAGE_ID } from "./languages";
import type { DocumentEditor, EditorDocument } from "./editor-document";
import {
    readStorage,
    useHydrated,
    usePersistedState,
    writeStorage,
} from "./use-persisted-state";

/**
 * Code saved to localStorage per language (`<storagePrefix>-code-<languageId>`),
 * so switching languages never loses work. The selected language is saved
 * apart from this, by the caller.
 */
export function createLocalCode(storagePrefix: string) {
    const codeKey = (id: string) => `${storagePrefix}-code-${id}`;
    const savedOr = (id: string, starterCode: string) =>
        readStorage(codeKey(id)) ?? starterCode;

    let editor: DocumentEditor | null = null;
    // The change listener is registered once, on attach, so it reads the
    // active language from here rather than a stale closure.
    let languageId = "";

    return {
        attach: (instance: DocumentEditor, id: string, starterCode: string) => {
            languageId = id;
            instance.setValue(savedOr(id, starterCode));
            instance.onDidChangeModelContent(() => {
                writeStorage(codeKey(languageId), instance.getValue());
            });
            editor = instance;
        },
        switchLanguage: (id: string, starterCode: string) => {
            // Advance BEFORE setValue, so the synchronous change listener
            // saves the restored code under the new language's key.
            languageId = id;
            editor?.setValue(savedOr(id, starterCode));
        },
        reset: (starterCode: string) => {
            editor?.setValue(starterCode);
        },
    };
}

/**
 * The editor's code and language in this browser's localStorage, under
 * `storagePrefix` (one per page, e.g. `problem-12`).
 */
export function useLocalDocument(storagePrefix: string): EditorDocument {
    // Saved values render as their defaults until hydration finishes.
    const hydrated = useHydrated();
    const [languageId, setLanguageId] = usePersistedState(
        `${storagePrefix}-language`,
        DEFAULT_LANGUAGE_ID,
    );

    const codeRef = useRef<ReturnType<typeof createLocalCode> | null>(null);
    codeRef.current ??= createLocalCode(storagePrefix);
    const code = codeRef.current;

    return useMemo(
        () => ({
            isReady: hydrated,
            languageId,
            attach: code.attach,
            switchLanguage(id: string, starterCode: string) {
                code.switchLanguage(id, starterCode);
                setLanguageId(id);
            },
            reset: code.reset,
        }),
        [hydrated, languageId, code, setLanguageId],
    );
}
