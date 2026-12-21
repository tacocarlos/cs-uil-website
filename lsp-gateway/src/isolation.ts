import { chownSync, mkdirSync } from "node:fs";
import { chmod, rename } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Keeps language servers away from the gateway and from each other. Student
 * code can make a server read files just by naming them (`#include`), so a
 * server must not be able to read anything worth hiding.
 *
 * With SESSION_UID_BASE set (the Docker image does), the gateway runs as
 * root and starts each session's server as a user of its own, which can't
 * read the gateway's environment (it holds the shared secret) or another
 * session's files. Unset, servers run as the gateway's own user, which is
 * only fit for local development.
 */

/** Hands out user IDs, lowest free one first. */
export class UidPool {
    private readonly used = new Set<number>();

    constructor(private readonly base: number | undefined) {}

    /** Undefined when sessions aren't isolated. */
    acquire(): number | undefined {
        if (this.base === undefined) return undefined;
        let uid = this.base;
        while (this.used.has(uid)) uid++;
        this.used.add(uid);
        return uid;
    }

    release(uid: number | undefined): void {
        if (uid !== undefined) this.used.delete(uid);
    }
}

/** Fails if sessions should be isolated but can't be. */
export function checkIsolation(uidBase: number | undefined): void {
    if (uidBase !== undefined && process.getuid?.() !== 0) {
        throw new Error(
            "SESSION_UID_BASE is set, so the gateway must run as root to start servers as other users",
        );
    }
}

/**
 * A session's directories. The session user can't write to `root`, so it
 * can't swap the others for links to somewhere else.
 */
export type SessionDirs = {
    root: string;
    /** The editor's workspace. */
    project: string;
    /** Server state, kept out of the workspace. */
    state: string;
    home: string;
    tmp: string;
};

export function createSessionDirs(
    root: string,
    uid: number | undefined,
): SessionDirs {
    const state = join(root, "state");
    const dirs = {
        root,
        project: join(root, "project"),
        state,
        home: join(state, "home"),
        tmp: join(state, "tmp"),
    };
    mkdirSync(root, { mode: 0o750 });
    if (uid !== undefined) chownSync(root, 0, uid);
    for (const dir of [dirs.project, dirs.state, dirs.home, dirs.tmp]) {
        mkdirSync(dir, { mode: 0o700 });
        if (uid !== undefined) chownSync(dir, uid, uid);
    }
    return dirs;
}

/**
 * Writes a file into the workspace by moving a finished copy into place.
 * Writing to the path itself would follow a link left there by the server,
 * with the gateway's permissions.
 */
export async function writeProjectFile(
    dirs: SessionDirs,
    name: string,
    content: string,
): Promise<void> {
    if (dirname(name) !== ".") throw new Error(`Not a file name: ${name}`);
    const draft = join(dirs.root, `draft-${crypto.randomUUID()}`);
    await Bun.write(draft, content);
    await chmod(draft, 0o644);
    await rename(draft, join(dirs.project, name));
}

/** Environment variables servers need. Never the gateway's own settings. */
const PASSED_ON = [
    "PATH",
    "HOME",
    "TMPDIR",
    "LANG",
    "JAVA_HOME",
    "DOTNET_ROOT",
    "DOTNET_CLI_TELEMETRY_OPTOUT",
    "DOTNET_NOLOGO",
    "DOTNET_SKIP_FIRST_TIME_EXPERIENCE",
    "DOTNET_SYSTEM_GLOBALIZATION_INVARIANT",
    "RUSTUP_HOME",
    "CARGO_HOME",
    "CARGO_NET_OFFLINE",
];

export function serverEnv(
    dirs: SessionDirs,
    uid: number | undefined,
    env: Record<string, string | undefined> = process.env,
): Record<string, string> {
    const passed: Record<string, string> = {};
    for (const name of PASSED_ON) {
        const value = env[name];
        if (value !== undefined) passed[name] = value;
    }
    return uid === undefined
        ? passed
        : { ...passed, HOME: dirs.home, TMPDIR: dirs.tmp };
}

/** `command`, run as the session's user with no way to gain privileges. */
export function asSessionUser(
    command: string[],
    uid: number | undefined,
): string[] {
    if (uid === undefined) return command;
    return [
        "setpriv",
        `--reuid=${uid}`,
        `--regid=${uid}`,
        "--clear-groups",
        "--inh-caps=-all",
        "--no-new-privs",
        "--",
        ...command,
    ];
}

/**
 * Kills everything the session's user still runs (servers start helpers of
 * their own), so nothing is left when its user ID is used again.
 */
export async function killSessionUser(uid: number | undefined): Promise<void> {
    if (uid === undefined) return;
    // -1 is every process this user may signal, which is only its own.
    await Bun.spawn(asSessionUser(["sh", "-c", "kill -KILL -1"], uid), {
        env: { PATH: process.env.PATH ?? "" },
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
    }).exited;
}
