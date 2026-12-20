import { afterEach, describe, expect, test, vi } from "vitest";
import type { DocumentEditor } from "./editor-document";
import { createLocalCode } from "./local-document";

/** A browser-like window whose localStorage holds `saved`. */
function stubStorage(saved: Record<string, string>) {
    vi.stubGlobal("window", {
        localStorage: {
            getItem: (key: string) => saved[key] ?? null,
            setItem: (key: string, value: string) => {
                saved[key] = value;
            },
        },
    });
    return saved;
}

/**
 * Monaco's relevant behaviour: setValue fires the change listeners
 * synchronously, as does typing.
 */
function fakeEditor() {
    let value = "";
    const listeners: (() => void)[] = [];
    const editor = {
        getValue: () => value,
        setValue: (next: string) => {
            value = next;
            listeners.forEach((l) => l());
        },
        onDidChangeModelContent: (listener: () => void) => {
            listeners.push(listener);
            return { dispose: () => undefined };
        },
    };
    return {
        editor: editor as unknown as DocumentEditor,
        type: (next: string) => editor.setValue(next),
        value: () => value,
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("createLocalCode", () => {
    test("shows the starter code when nothing is saved", () => {
        stubStorage({});
        const fake = fakeEditor();
        createLocalCode("p").attach(fake.editor, "62", "class Main {}");
        expect(fake.value()).toBe("class Main {}");
    });

    test("shows saved code over the starter", () => {
        stubStorage({ "p-code-62": "saved java" });
        const fake = fakeEditor();
        createLocalCode("p").attach(fake.editor, "62", "class Main {}");
        expect(fake.value()).toBe("saved java");
    });

    test("saves edits under the current language", () => {
        const saved = stubStorage({});
        const fake = fakeEditor();
        createLocalCode("p").attach(fake.editor, "62", "");
        fake.type("edited");
        expect(saved["p-code-62"]).toBe("edited");
    });

    test("switching languages keeps each language's code", () => {
        const saved = stubStorage({ "p-code-71": "saved python" });
        const fake = fakeEditor();
        const code = createLocalCode("p");
        code.attach(fake.editor, "62", "");
        fake.type("java work");

        code.switchLanguage("71", "print()");
        expect(fake.value()).toBe("saved python");
        // The restored code is saved under the new language, and the old
        // language's work is untouched.
        expect(saved["p-code-71"]).toBe("saved python");
        expect(saved["p-code-62"]).toBe("java work");

        fake.type("python work");
        expect(saved["p-code-71"]).toBe("python work");

        code.switchLanguage("62", "");
        expect(fake.value()).toBe("java work");
    });

    test("switching to a new language shows its starter", () => {
        stubStorage({});
        const fake = fakeEditor();
        const code = createLocalCode("p");
        code.attach(fake.editor, "62", "");
        code.switchLanguage("71", "print()");
        expect(fake.value()).toBe("print()");
    });

    test("reset replaces the code with the starter and saves it", () => {
        const saved = stubStorage({ "p-code-62": "old" });
        const fake = fakeEditor();
        const code = createLocalCode("p");
        code.attach(fake.editor, "62", "class Main {}");
        code.reset("class Main {}");
        expect(fake.value()).toBe("class Main {}");
        expect(saved["p-code-62"]).toBe("class Main {}");
    });

    test("pages don't share code", () => {
        const saved = stubStorage({});
        const a = fakeEditor();
        createLocalCode("problem-1").attach(a.editor, "62", "");
        a.type("one");
        const b = fakeEditor();
        createLocalCode("problem-2").attach(b.editor, "62", "starter");
        expect(b.value()).toBe("starter");
        expect(saved["problem-1-code-62"]).toBe("one");
    });

    test("does nothing before an editor is attached", () => {
        stubStorage({});
        const code = createLocalCode("p");
        expect(() => {
            code.switchLanguage("71", "");
            code.reset("");
        }).not.toThrow();
    });
});
