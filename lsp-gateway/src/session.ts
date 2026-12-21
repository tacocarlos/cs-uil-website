import { chownSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Config } from "./config";
import { encodeMessage, MessageReader } from "./framing";
import {
    asSessionUser,
    createSessionDirs,
    killSessionUser,
    type SessionDirs,
    serverEnv,
    type UidPool,
    writeProjectFile,
} from "./isolation";
import { checkClientMessage } from "./messages";
import {
    answerServerRequest,
    formattingFiles,
    mirroredFiles,
    projectFiles,
    serverCommand,
    withInitializationOptions,
} from "./servers";
import {
    CLIENT_WORKSPACE_URI,
    documentToMirror,
    formattingOptions,
    rewriteUris,
    sessionWorkspaceUri,
} from "./workspace";

/** WebSocket close codes the editor distinguishes (4000–4999 are app-defined). */
export const CLOSE_IDLE = 4000;
export const CLOSE_SERVER_EXITED = 4001;
/** Standard "Service Restart": the gateway is shutting down (e.g. a deploy). */
export const CLOSE_RESTART = 1012;

const KILL_GRACE_MS = 5_000;

type Callbacks = {
    /** Send a JSON message to the browser. */
    send: (json: string) => void;
    /** Close the browser connection. */
    close: (code: number, reason: string) => void;
};

/** One language server process serving one browser connection. */
export class Session {
    readonly id = crypto.randomUUID();
    /** Everything for this session; deleted when it ends. */
    private readonly dirs: SessionDirs;
    /** The user its server runs as, if sessions are isolated. */
    private readonly uid: number | undefined;
    private readonly serverUri: string;
    private readonly process: Subprocess<"pipe", "pipe", "pipe">;
    private readonly reader = new MessageReader();
    /** Keeps client messages in order while files are written to disk. */
    private queue: Promise<void> = Promise.resolve();
    private idleTimer: ReturnType<typeof setTimeout> | undefined;
    private disposed = false;
    private disposing: Promise<void> | undefined;

    constructor(
        readonly serverId: string,
        readonly userId: string,
        private readonly config: Config,
        private readonly callbacks: Callbacks,
        private readonly uids: UidPool,
    ) {
        this.uid = uids.acquire();
        const root = join(config.workspaceRoot, this.id);
        try {
            this.dirs = createSessionDirs(root, this.uid);
            this.serverUri = sessionWorkspaceUri(this.dirs.project);
            this.process = this.start();
        } catch (error) {
            rmSync(root, { recursive: true, force: true });
            uids.release(this.uid);
            throw error;
        }

        void this.pumpStdout();
        void this.pumpStderr();
        this.resetIdleTimer();
        log("session started", { session: this.id, server: serverId, userId });
    }

    private start(): Subprocess<"pipe", "pipe", "pipe"> {
        const { project, state } = this.dirs;
        // Nothing of the session's is running yet, so these can be written
        // in place.
        const files = Object.entries(projectFiles(this.serverId));
        for (const [path, content] of files) {
            const file = join(project, path);
            const dir = dirname(file);
            mkdirSync(dir, { recursive: true });
            if (this.uid !== undefined && dir !== project) {
                chownSync(dir, this.uid, this.uid);
            }
            writeFileSync(file, content);
            // Some servers update their project files.
            if (this.uid !== undefined) chownSync(file, this.uid, this.uid);
        }

        const command = serverCommand(this.serverId, { state, project });
        if (!command) {
            throw new Error(`Unknown language server "${this.serverId}"`);
        }
        return Bun.spawn(asSessionUser(command, this.uid), {
            cwd: project,
            env: serverEnv(this.dirs, this.uid),
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
            onExit: (_proc, exitCode, signal) => {
                if (this.disposed) return;
                log("server exited", { session: this.id, exitCode, signal });
                this.callbacks.close(
                    CLOSE_SERVER_EXITED,
                    "language server exited",
                );
            },
        });
    }

    /** Handles one JSON message from the browser. */
    fromClient(raw: string): void {
        this.resetIdleTimer();
        this.queue = this.queue
            .then(() => this.forwardToServer(raw))
            .catch((error: unknown) =>
                log("dropped client message", {
                    session: this.id,
                    error: String(error),
                }),
            );
    }

    /** Closes the browser connection; the socket's close handler disposes. */
    closeClient(code: number, reason: string): void {
        this.callbacks.close(code, reason);
    }

    /** Safe to call more than once; every caller waits for the cleanup. */
    dispose(): Promise<void> {
        this.disposing ??= this.cleanUp();
        return this.disposing;
    }

    private async cleanUp(): Promise<void> {
        this.disposed = true;
        clearTimeout(this.idleTimer);

        this.process.kill("SIGTERM");
        const killTimer = setTimeout(
            () => this.process.kill("SIGKILL"),
            KILL_GRACE_MS,
        );
        await this.process.exited;
        clearTimeout(killTimer);

        await killSessionUser(this.uid);
        await rm(this.dirs.root, { recursive: true, force: true });
        this.uids.release(this.uid);
        log("session ended", { session: this.id });
    }

    private async forwardToServer(raw: string): Promise<void> {
        const files = mirroredFiles(this.serverId);
        const checked = checkClientMessage(JSON.parse(raw), files);
        if (!checked.ok) {
            log("refused client message", {
                session: this.id,
                method: checked.method,
            });
            if (checked.id !== undefined) {
                this.callbacks.send(
                    JSON.stringify({
                        jsonrpc: "2.0",
                        id: checked.id,
                        error: { code: -32601, message: "Not supported" },
                    }),
                );
            }
            return;
        }
        const { message } = checked;

        const mirror = documentToMirror(message, files);
        if (mirror) {
            await writeProjectFile(this.dirs, mirror.fileName, mirror.text);
        }

        // Some servers (clangd) take indentation from a config file, so
        // update it to match this request before the server sees it.
        const options = formattingOptions(message);
        if (options) {
            const configs = formattingFiles(this.serverId, options);
            for (const [name, content] of Object.entries(configs)) {
                await writeProjectFile(this.dirs, name, content);
            }
        }

        const rewritten = rewriteUris(
            withInitializationOptions(this.serverId, message),
            CLIENT_WORKSPACE_URI,
            this.serverUri,
        );
        this.process.stdin.write(encodeMessage(JSON.stringify(rewritten)));
        await this.process.stdin.flush();
    }

    private async pumpStdout(): Promise<void> {
        for await (const chunk of this.process.stdout) {
            for (const body of this.reader.push(chunk)) {
                const message: unknown = JSON.parse(body);
                const answer = answerServerRequest(this.serverId, message);
                if (answer) {
                    this.process.stdin.write(
                        encodeMessage(JSON.stringify(answer)),
                    );
                    await this.process.stdin.flush();
                    continue;
                }
                const rewritten = rewriteUris(
                    message,
                    this.serverUri,
                    CLIENT_WORKSPACE_URI,
                );
                this.callbacks.send(JSON.stringify(rewritten));
            }
        }
    }

    private async pumpStderr(): Promise<void> {
        const decoder = new TextDecoder();
        for await (const chunk of this.process.stderr) {
            const text = decoder.decode(chunk).trim();
            if (text) {
                log("server stderr", {
                    session: this.id,
                    text: text.slice(0, 500),
                });
            }
        }
    }

    private resetIdleTimer(): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => {
            log("idle timeout", { session: this.id });
            this.callbacks.close(CLOSE_IDLE, "idle timeout");
        }, this.config.idleTimeoutMs);
    }
}

export function log(event: string, fields: Record<string, unknown> = {}) {
    console.log(
        JSON.stringify({ time: new Date().toISOString(), event, ...fields }),
    );
}
