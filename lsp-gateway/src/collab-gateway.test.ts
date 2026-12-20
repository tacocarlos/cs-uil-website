/**
 * End-to-end: runs the real gateway against a fake website and connects
 * y-websocket clients over real WebSockets.
 */
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Server, Subprocess } from "bun";
import { createClient, waitFor } from "../test/collab-client";
import { SIGNATURE_HEADER, signRequest, verifyRequest } from "./signature";
import type { CollabEvent } from "./website";

const SECRET = "c".repeat(32);
const PORT = 32_000 + Math.floor(Math.random() * 1000);
const workspaceRoot = mkdtempSync(join(tmpdir(), "collab-gateway-test-"));

let gateway: Subprocess;
let website: Server<undefined>;
/** Every event the fake website accepted. */
const events: CollabEvent[] = [];
let badSignatures = 0;
let healthy = false;

function token(roomId: string, claims: Record<string, unknown> = {}) {
    const payload = {
        sub: "alice",
        srv: `collab:${roomId}`,
        exp: Math.floor(Date.now() / 1000) + 60,
        name: "Alice",
        max: 4,
        ...claims,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = createHmac("sha256", SECRET).update(body).digest("base64url");
    return `${body}.${sig}`;
}

function connect(roomId: string, claims: Record<string, unknown> = {}) {
    const ws = new WebSocket(
        `ws://localhost:${PORT}/collab/${roomId}?token=${encodeURIComponent(token(roomId, claims))}`,
    );
    ws.binaryType = "arraybuffer";
    const client = createClient((data) => ws.send(data));
    ws.onmessage = (e) => client.receive(new Uint8Array(e.data as ArrayBuffer));
    const opened = new Promise<void>((resolve) => {
        ws.onopen = () => {
            client.start();
            resolve();
        };
    });
    const closed = new Promise<number>((resolve) => {
        ws.onclose = (e) => resolve(e.code);
    });
    return { ws, client, opened, closed };
}

beforeAll(async () => {
    website = Bun.serve({
        port: 0,
        async fetch(req) {
            const body = await req.text();
            if (
                !verifyRequest(req.headers.get(SIGNATURE_HEADER), body, SECRET)
            ) {
                badSignatures++;
                return new Response("bad signature", { status: 401 });
            }
            const event = JSON.parse(body) as CollabEvent;
            events.push(event);
            if (event.type !== "load")
                return new Response(null, { status: 204 });
            if (event.roomId === "gone") {
                return new Response(null, { status: 404 });
            }
            return Response.json({
                state: null,
                hostId: "alice",
                currentHostId: "alice",
            });
        },
    });

    gateway = Bun.spawn([process.execPath, join(import.meta.dir, "index.ts")], {
        env: {
            ...process.env,
            PORT: String(PORT),
            LSP_GATEWAY_SECRET: SECRET,
            WORKSPACE_ROOT: workspaceRoot,
            WEBSITE_URL: `http://localhost:${website.port}`,
            COLLAB_SNAPSHOT_DELAY_MS: "50",
        },
        stdout: "ignore",
        stderr: "inherit",
    });
    await waitFor(() => {
        void fetch(`http://localhost:${PORT}/health`)
            .then((r) => r.ok && (healthy = true))
            .catch(() => {});
        return healthy;
    }, 10_000);
});

afterAll(async () => {
    gateway.kill();
    await gateway.exited;
    await website.stop(true);
    rmSync(workspaceRoot, { recursive: true, force: true });
});

describe("collab route", () => {
    test("checks the token's room and claims", async () => {
        const url = (path: string, tok: string) =>
            fetch(`http://localhost:${PORT}${path}?token=${tok}`);
        // Valid, but not a WebSocket upgrade.
        expect((await url("/collab/r1", token("r1"))).status).toBe(400);
        expect((await url("/collab/r2", token("r1"))).status).toBe(401);
        expect(
            (await url("/collab/r1", token("r1", { max: undefined }))).status,
        ).toBe(401);
        expect((await url("/collab/r1", token("r1", { max: 50 }))).status).toBe(
            401,
        );
    });

    test("syncs members, reports presence and saves snapshots", async () => {
        const alice = connect("sync-room");
        const bob = connect("sync-room", { sub: "bob", name: "Bob" });
        await Promise.all([alice.opened, bob.opened]);

        alice.client.doc.getText("code").insert(0, "print(1)");
        await waitFor(() => bob.client.text() === "print(1)");
        await waitFor(() =>
            events.some(
                (e) =>
                    e.type === "presence" &&
                    e.roomId === "sync-room" &&
                    e.userIds.join() === "alice,bob",
            ),
        );
        await waitFor(() =>
            events.some(
                (e) => e.type === "snapshot" && e.roomId === "sync-room",
            ),
        );

        alice.ws.close();
        bob.ws.close();
        await Promise.all([alice.closed, bob.closed]);
        await waitFor(() =>
            events.some(
                (e) =>
                    e.type === "presence" &&
                    e.roomId === "sync-room" &&
                    e.userIds.length === 0,
            ),
        );
        expect(badSignatures).toBe(0);
    });

    test("closes connections to deleted rooms", async () => {
        const { closed } = connect("gone");
        expect(await closed).toBe(4004);
    });

    test("kicks a member when the website asks (signed)", async () => {
        const alice = connect("kick-room");
        const bob = connect("kick-room", { sub: "bob", name: "Bob" });
        await Promise.all([alice.opened, bob.opened]);
        await waitFor(() => bob.client.gatewayState() !== undefined);

        const kick = (body: string, signature: string) =>
            fetch(`http://localhost:${PORT}/internal/collab/kick-room/kick`, {
                method: "POST",
                headers: { [SIGNATURE_HEADER]: signature },
                body,
            });
        const body = JSON.stringify({ userId: "bob", reason: "removed" });
        expect((await kick(body, "1.bad")).status).toBe(401);
        expect(
            (
                await kick(
                    '{"reason":"nope"}',
                    signRequest('{"reason":"nope"}', SECRET),
                )
            ).status,
        ).toBe(400);

        const res = await kick(body, signRequest(body, SECRET));
        expect(await res.json()).toEqual({ closed: 1 });
        expect(await bob.closed).toBe(4003);
        expect(alice.ws.readyState).toBe(WebSocket.OPEN);
        alice.ws.close();
    });
});
