import { describe, expect, test } from "bun:test";
import { checkClientMessage } from "./messages";

const FILES = ["main.c", "main.cpp"];
const uri = "file:///workspace/main.cpp";
const position = { line: 1, character: 2 };

const check = (message: unknown) => checkClientMessage(message, FILES);
/** The params that get through, or undefined if the message is refused. */
function paramsOf(method: string, params: unknown, id?: number) {
    const checked = check({ jsonrpc: "2.0", id, method, params });
    return checked.ok ? checked.message.params : undefined;
}

describe("checkClientMessage", () => {
    test("initialize keeps only the editor's document capabilities", () => {
        const params = paramsOf(
            "initialize",
            {
                processId: 1,
                rootUri: "file:///",
                workspaceFolders: [{ uri: "file:///", name: "all" }],
                initializationOptions: { anything: true },
                capabilities: {
                    textDocument: { hover: {} },
                    experimental: { anything: true },
                },
            },
            1,
        );
        expect(params).toEqual({
            processId: null,
            clientInfo: { name: "cs-uil-website" },
            rootUri: "file:///workspace",
            workspaceFolders: [{ uri: "file:///workspace", name: "workspace" }],
            capabilities: {
                workspace: { configuration: true, workspaceFolders: true },
                textDocument: { hover: {} },
            },
        });
    });

    test.each([
        "textDocument/completion",
        "textDocument/hover",
        "textDocument/signatureHelp",
        "textDocument/definition",
    ])("%s keeps the document and position", (method) => {
        const params = { textDocument: { uri }, position, extra: 1 };
        expect(paramsOf(method, params, 1)).toEqual({
            textDocument: { uri },
            position,
        });
        expect(
            paramsOf(method, { textDocument: { uri }, position: {} }, 1),
        ).toBeUndefined();
    });

    test("passes document text and whole-document changes", () => {
        const textDocument = { uri, languageId: "cpp", version: 1, text: "x" };
        expect(paramsOf("textDocument/didOpen", { textDocument })).toEqual({
            textDocument,
        });
        const change = (contentChanges: unknown) =>
            paramsOf("textDocument/didChange", {
                textDocument: { uri, version: 2 },
                contentChanges,
            });
        expect(change([{ text: "y" }])).toEqual({
            textDocument: { uri, version: 2 },
            contentChanges: [{ text: "y" }],
        });
        expect(change([{ text: "y", range: {} }])).toBeUndefined();
        expect(change([])).toBeUndefined();
        expect(change("y")).toBeUndefined();
    });

    test("only the server's own source files can be named", () => {
        for (const other of [
            "file:///etc/hosts",
            "file:///workspace/main.py",
            "file:///workspace/../main.cpp",
            "file:///workspace/compile_commands.json",
            undefined,
        ]) {
            const textDocument = {
                uri: other,
                languageId: "cpp",
                version: 1,
                text: "",
            };
            expect(
                paramsOf("textDocument/didOpen", { textDocument }),
            ).toBeUndefined();
            expect(
                paramsOf("textDocument/hover", { textDocument, position }, 1),
            ).toBeUndefined();
        }
    });

    test("formatting keeps only checked options", () => {
        const format = (options: unknown) =>
            paramsOf(
                "textDocument/formatting",
                { textDocument: { uri }, options },
                1,
            );
        const options = { tabSize: 4, insertSpaces: true };
        expect(format({ ...options, extra: 1 })).toEqual({
            textDocument: { uri },
            options,
        });
        expect(format({ tabSize: "4", insertSpaces: true })).toBeUndefined();
    });

    test("refuses every other method, saying which request to answer", () => {
        for (const method of [
            "workspace/executeCommand",
            "workspace/didChangeConfiguration",
            "workspace/didChangeWatchedFiles",
            "textDocument/codeAction",
            "toString",
            "__proto__",
        ]) {
            expect(check({ id: 7, method, params: {} })).toEqual({
                ok: false,
                id: 7,
                method,
            });
            expect(check({ method, params: {} }).ok).toBe(false);
        }
    });

    test("requests and notifications can't stand in for each other", () => {
        expect(check({ method: "initialize", params: {} }).ok).toBe(false);
        expect(check({ id: 1, method: "initialized" }).ok).toBe(false);
    });

    test("refuses answers and malformed messages", () => {
        for (const message of [{ id: 1, result: [{}] }, [], null, "x", 1]) {
            expect(check(message).ok).toBe(false);
        }
    });
});
