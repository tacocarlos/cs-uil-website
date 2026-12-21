import { CLIENT_WORKSPACE_URI, formattingOptions } from "./workspace";

/**
 * What a browser may say to a language server. Language servers trust their
 * client: startup options, settings and commands can make some of them run
 * programs or open other files. So messages aren't passed through; each
 * allowed one is rebuilt here from the fields the website's editor sends
 * (`src/components/problem-workspace/lsp/lsp-client.ts`), and everything
 * else is dropped. Add a method here when the editor starts using it.
 */

type Fields = Record<string, unknown>;

export type ClientMessage = {
    jsonrpc: "2.0";
    id?: number | string;
    method: string;
    params?: unknown;
};

function isFields(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** The document's URI, if it's one of the server's own source files. */
function documentUri(params: Fields, files: readonly string[]) {
    const document = params.textDocument;
    if (!isFields(document)) return undefined;
    return files
        .map((file) => `${CLIENT_WORKSPACE_URI}/${file}`)
        .find((uri) => uri === document.uri);
}

type Rebuild = (params: Fields, files: readonly string[]) => unknown;

/** A question about a place in the document. */
const atPosition: Rebuild = (params, files) => {
    const uri = documentUri(params, files);
    const { position } = params;
    if (!uri || !isFields(position)) return undefined;
    const { line, character } = position;
    if (!isCount(line) || !isCount(character)) return undefined;
    return { textDocument: { uri }, position: { line, character } };
};

/** Rebuilds each request's params, or returns undefined to refuse it. */
const REQUESTS: Record<string, Rebuild> = {
    // The workspace is always the session's own, and there are no
    // initializationOptions: the gateway adds its own (see servers.ts).
    initialize: ({ capabilities }) => ({
        processId: null,
        clientInfo: { name: "cs-uil-website" },
        rootUri: CLIENT_WORKSPACE_URI,
        workspaceFolders: [{ uri: CLIENT_WORKSPACE_URI, name: "workspace" }],
        capabilities: {
            workspace: { configuration: true, workspaceFolders: true },
            textDocument:
                isFields(capabilities) && isFields(capabilities.textDocument)
                    ? capabilities.textDocument
                    : {},
        },
    }),
    "textDocument/completion": atPosition,
    "textDocument/hover": atPosition,
    "textDocument/signatureHelp": atPosition,
    "textDocument/definition": atPosition,
    // One of the server's own completion items, sent back for its details.
    "completionItem/resolve": (item) =>
        typeof item.label === "string" ? item : undefined,
    "textDocument/formatting": (params, files) => {
        const uri = documentUri(params, files);
        const options = formattingOptions({
            method: "textDocument/formatting",
            params,
        });
        return uri && options ? { textDocument: { uri }, options } : undefined;
    },
    shutdown: () => null,
};

/** Like REQUESTS, for messages that get no answer. */
const NOTIFICATIONS: Record<string, Rebuild> = {
    initialized: () => ({}),
    "textDocument/didOpen": (params, files) => {
        const uri = documentUri(params, files);
        const { languageId, version, text } = (params.textDocument ??
            {}) as Fields;
        if (
            !uri ||
            typeof languageId !== "string" ||
            !/^[a-z]{1,20}$/.test(languageId) ||
            !isCount(version) ||
            typeof text !== "string"
        ) {
            return undefined;
        }
        return { textDocument: { uri, languageId, version, text } };
    },
    // Whole-document changes only, which is all the editor sends.
    "textDocument/didChange": (params, files) => {
        const uri = documentUri(params, files);
        const { version } = (params.textDocument ?? {}) as Fields;
        const changes: unknown = params.contentChanges;
        const last: unknown = Array.isArray(changes)
            ? changes.at(-1)
            : undefined;
        if (
            !uri ||
            !isCount(version) ||
            !isFields(last) ||
            last.range !== undefined ||
            typeof last.text !== "string"
        ) {
            return undefined;
        }
        return {
            textDocument: { uri, version },
            contentChanges: [{ text: last.text }],
        };
    },
    exit: () => null,
};

export type CheckedMessage =
    | { ok: true; message: ClientMessage }
    /** `id` is set if the browser is waiting for an answer. */
    | { ok: false; id?: number | string; method: string };

/**
 * The message to send the language server in place of the browser's, or a
 * refusal. `files` are the source files the server's editor may open.
 */
export function checkClientMessage(
    raw: unknown,
    files: readonly string[],
): CheckedMessage {
    if (!isFields(raw) || typeof raw.method !== "string") {
        // Answers too: the gateway answers the server's requests itself.
        return { ok: false, method: "(not a request)" };
    }
    const { method } = raw;
    const id =
        typeof raw.id === "number" || typeof raw.id === "string"
            ? raw.id
            : undefined;
    const table = id === undefined ? NOTIFICATIONS : REQUESTS;
    const params = Object.hasOwn(table, method)
        ? table[method]!(isFields(raw.params) ? raw.params : {}, files)
        : undefined;
    if (params === undefined) {
        return { ok: false, id, method: method.slice(0, 100) };
    }
    return {
        ok: true,
        message: {
            jsonrpc: "2.0",
            ...(id !== undefined && { id }),
            method,
            params,
        },
    };
}
