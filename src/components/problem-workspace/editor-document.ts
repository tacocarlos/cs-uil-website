import type { editor } from "monaco-editor";

/** The parts of the Monaco editor the local document reads and writes. */
export type DocumentEditor = Pick<
    editor.IStandaloneCodeEditor,
    "getValue" | "setValue" | "onDidChangeModelContent"
>;

/**
 * Where the editor's code and selected language live. `useEditorCore`
 * (use-code-editor.ts) owns everything else: languages, themes, options,
 * the LSP, formatting.
 *
 * - local (local-document.ts): this browser's localStorage, per page
 * - collaborative rooms (components/collab/use-collab-document.ts): a
 *   document shared with teammates
 *
 * Ids passed in are already resolved against the available languages, and
 * starter code is that language's.
 */
export type EditorDocument = {
    /** False until the language and code to show are known. */
    isReady: boolean;
    /**
     * The selected language. It may not be available on this Judge0, in
     * which case the editor falls back to the default language.
     */
    languageId: string;
    /** Fills the newly mounted editor and keeps the document in step with it. */
    attach: (
        editor: editor.IStandaloneCodeEditor,
        languageId: string,
        starterCode: string,
    ) => void;
    /** Selects another language and shows its code (its starter if new). */
    switchLanguage: (languageId: string, starterCode: string) => void;
    /** Replaces the current language's code with its starter code. */
    reset: (starterCode: string) => void;
};
