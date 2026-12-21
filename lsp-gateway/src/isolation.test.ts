import { afterAll, describe, expect, test } from "bun:test";
import {
    lstatSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    asSessionUser,
    createSessionDirs,
    serverEnv,
    UidPool,
    writeProjectFile,
} from "./isolation";

const root = mkdtempSync(join(tmpdir(), "isolation-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("UidPool", () => {
    test("never gives two sessions the same user", () => {
        const pool = new UidPool(20_000);
        expect([pool.acquire(), pool.acquire()]).toEqual([20_000, 20_001]);
        pool.release(20_000);
        expect([pool.acquire(), pool.acquire()]).toEqual([20_000, 20_002]);
    });

    test("gives none when sessions aren't isolated", () => {
        expect(new UidPool(undefined).acquire()).toBeUndefined();
    });
});

describe("serverEnv", () => {
    const dirs = createSessionDirs(join(root, "env"), undefined);
    const env = {
        PATH: "/bin",
        HOME: "/root",
        LSP_GATEWAY_SECRET: "secret",
        WEBSITE_URL: "https://site.example",
    };

    test("leaves out the gateway's own settings", () => {
        expect(serverEnv(dirs, undefined, env)).toEqual({
            PATH: "/bin",
            HOME: "/root",
        });
    });

    test("gives an isolated session its own home", () => {
        expect(serverEnv(dirs, 20_000, env)).toEqual({
            PATH: "/bin",
            HOME: dirs.home,
            TMPDIR: dirs.tmp,
        });
    });
});

describe("writeProjectFile", () => {
    const dirs = createSessionDirs(join(root, "write"), undefined);

    test("replaces a link instead of writing through it", async () => {
        const outside = join(root, "outside");
        writeFileSync(outside, "untouched");
        symlinkSync(outside, join(dirs.project, "main.c"));

        await writeProjectFile(dirs, "main.c", "int x;");
        expect(readFileSync(outside, "utf8")).toBe("untouched");
        const file = join(dirs.project, "main.c");
        expect(lstatSync(file).isSymbolicLink()).toBe(false);
        expect(readFileSync(file, "utf8")).toBe("int x;");
    });

    test("refuses paths", () => {
        expect(writeProjectFile(dirs, "../x", "")).rejects.toThrow();
    });
});

test("asSessionUser leaves the command alone without isolation", () => {
    expect(asSessionUser(["clangd"], undefined)).toEqual(["clangd"]);
    expect(asSessionUser(["clangd"], 20_000)).toContain("--reuid=20000");
});
