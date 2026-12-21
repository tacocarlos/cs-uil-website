import { describe, expect, test } from "bun:test";
import {
    answerServerRequest,
    clangFormatStyle,
    formattingFiles,
    projectFiles,
    rustfmtConfig,
    serverCommand,
    withInitializationOptions,
} from "./servers";

describe("formattingFiles", () => {
    test("gives clangd a .clang-format matching the editor", () => {
        expect(
            formattingFiles("clangd", { tabSize: 4, insertSpaces: true }),
        ).toEqual({
            ".clang-format": clangFormatStyle({
                tabSize: 4,
                insertSpaces: true,
            }),
        });
    });

    test("gives rust-analyzer a rustfmt.toml matching the editor", () => {
        expect(
            formattingFiles("rust", { tabSize: 2, insertSpaces: false }),
        ).toEqual({
            "rustfmt.toml": rustfmtConfig({ tabSize: 2, insertSpaces: false }),
        });
    });

    test("writes nothing for servers that read the request's options", () => {
        expect(
            formattingFiles("java", { tabSize: 4, insertSpaces: true }),
        ).toEqual({});
    });
});

describe("clangFormatStyle", () => {
    test("spaces", () => {
        const style = clangFormatStyle({ tabSize: 4, insertSpaces: true });
        expect(style).toContain("IndentWidth: 4\n");
        expect(style).toContain("UseTab: Never\n");
        expect(style).toContain("AccessModifierOffset: -4\n");
    });

    test("tabs indent with tabs only", () => {
        const style = clangFormatStyle({ tabSize: 8, insertSpaces: false });
        expect(style).toContain("TabWidth: 8\n");
        expect(style).toContain("UseTab: ForIndentation\n");
    });
});

describe("rustfmtConfig", () => {
    test("pins the edition and follows the editor's indentation", () => {
        expect(rustfmtConfig({ tabSize: 2, insertSpaces: true })).toBe(
            'edition = "2018"\ntab_spaces = 2\nhard_tabs = false\n',
        );
        expect(rustfmtConfig({ tabSize: 4, insertSpaces: false })).toContain(
            "hard_tabs = true",
        );
    });
});

describe("withInitializationOptions", () => {
    test("sets rust-analyzer's options, replacing any given", () => {
        const message = withInitializationOptions("rust", {
            id: 0,
            method: "initialize",
            params: {
                rootUri: "file:///workspace",
                initializationOptions: { a: 1 },
            },
        });
        expect(message.params.rootUri).toBe("file:///workspace");
        expect(message.params.initializationOptions).toMatchObject({
            checkOnSave: false,
            procMacro: { enable: false },
        });
        expect(message.params.initializationOptions).not.toHaveProperty("a");
    });

    test("leaves other messages and servers alone", () => {
        const didOpen = { method: "textDocument/didOpen", params: {} };
        expect(withInitializationOptions("rust", didOpen)).toBe(didOpen);
        const init = { id: 0, method: "initialize", params: {} };
        expect(withInitializationOptions("java", init)).toBe(init);
    });
});

describe("answerServerRequest", () => {
    const request = (items: { section?: string }[]) => ({
        jsonrpc: "2.0",
        id: 3,
        method: "workspace/configuration",
        params: { items },
    });

    test("answers csharp-ls with formatting options enabled", () => {
        expect(
            answerServerRequest(
                "csharp",
                request([
                    { section: "csharp" },
                    { section: "csharp.applyFormattingOptions" },
                    { section: "editor" },
                ]),
            ),
        ).toEqual({
            jsonrpc: "2.0",
            id: 3,
            result: [{ applyFormattingOptions: true }, true, null],
        });
    });

    test("answers other servers with defaults", () => {
        expect(answerServerRequest("java", request([{}, {}]))?.result).toEqual([
            null,
            null,
        ]);
    });

    test("acknowledges other requests", () => {
        expect(
            answerServerRequest("java", {
                id: "a",
                method: "client/registerCapability",
            }),
        ).toEqual({ jsonrpc: "2.0", id: "a", result: null });
    });

    test("leaves notifications and answers to the browser", () => {
        for (const message of [
            { method: "window/logMessage" },
            { id: 1, result: {} },
        ]) {
            expect(answerServerRequest("csharp", message)).toBeUndefined();
        }
    });
});

describe("new language servers", () => {
    const dirs = { state: "/s/state", project: "/s/project" };

    test.each(["javascript", "typescript", "rust", "csharp"])(
        "%s has a command and project files",
        (id) => {
            expect(serverCommand(id, dirs)?.length).toBeGreaterThan(0);
            expect(Object.keys(projectFiles(id)).length).toBeGreaterThan(0);
        },
    );

    test("project files parse and pin the contest language versions", () => {
        const ts = JSON.parse(projectFiles("typescript")["tsconfig.json"]!);
        expect(ts.compilerOptions.target).toBe("es2019");
        const js = JSON.parse(projectFiles("javascript")["jsconfig.json"]!);
        expect(js.compilerOptions.lib).toEqual(["es2019"]);
        expect(projectFiles("rust")["Cargo.toml"]).toContain(
            'edition = "2018"',
        );
        expect(projectFiles("csharp")["main.csproj"]).toContain(
            "<LangVersion>8.0</LangVersion>",
        );
    });
});
