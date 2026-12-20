import { afterEach, describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { createClient, type TestClient, waitFor } from "../test/collab-client";
import {
    CLOSE_REMOVED,
    CLOSE_ROOM_FULL,
    CLOSE_ROOM_GONE,
    CLOSE_TOO_MANY_CONNECTIONS,
    CLOSE_TRY_AGAIN,
    CollabRooms,
    Peer,
} from "./collab";
import type { RoomInfo, Website } from "./website";

const ROOM = "room-1";

/** Records every call; `rooms` holds what `load` returns. */
function fakeWebsite() {
    const calls: { type: string; roomId: string; value?: unknown }[] = [];
    const rooms = new Map<string, RoomInfo>([
        [ROOM, { state: null, hostId: "alice", currentHostId: "alice" }],
    ]);
    let failLoads = 0;
    const website: Website = {
        async load(roomId) {
            calls.push({ type: "load", roomId });
            if (failLoads > 0) {
                failLoads--;
                throw new Error("website down");
            }
            return rooms.get(roomId) ?? null;
        },
        async snapshot(roomId, state) {
            calls.push({ type: "snapshot", roomId, value: state });
            return rooms.has(roomId);
        },
        async presence(roomId, userIds) {
            calls.push({ type: "presence", roomId, value: userIds });
            return rooms.has(roomId);
        },
        async host(roomId, userId) {
            calls.push({ type: "host", roomId, value: userId });
            return rooms.has(roomId);
        },
    };
    return {
        website,
        calls,
        rooms,
        failNextLoad: () => failLoads++,
        of: (type: string) =>
            calls.filter((c) => c.type === type).map((c) => c.value),
    };
}

const opened: TestClient[] = [];

function setup(
    overrides: Partial<{
        maxRooms: number;
        maxConnectionsPerUser: number;
        hostGraceMs: number;
    }> = {},
) {
    const site = fakeWebsite();
    const rooms = new CollabRooms({
        website: site.website,
        timings: {
            snapshotDelayMs: 20,
            snapshotMaxDelayMs: 100,
            hostGraceMs: overrides.hostGraceMs ?? 30,
        },
        limits: {
            maxRooms: overrides.maxRooms ?? 10,
            maxConnectionsPerUser: overrides.maxConnectionsPerUser ?? 4,
        },
        // Always pick the first candidate.
        random: () => 0,
    });

    /** Connects a client to a room through an in-memory "socket". */
    function connect(userId: string, max = 4, roomId = ROOM) {
        const closed: { code: number; reason: string }[] = [];
        let peer: Peer | undefined;
        const client = createClient((data) => {
            if (peer) rooms.receive(peer, data);
        });
        opened.push(client);
        const joined = rooms.join(
            roomId,
            { userId, name: `${userId}'s name` },
            max,
            {
                send: (data) => client.receive(data),
                close: (code, reason) => {
                    closed.push({ code, reason });
                    if (peer) rooms.leave(peer);
                },
            },
        );
        if (joined instanceof Peer) {
            peer = joined;
            client.start();
        } else {
            closed.push(joined);
        }
        return {
            client,
            closed,
            leave: () => peer && rooms.leave(peer),
        };
    }

    return { site, rooms, connect };
}

afterEach(() => {
    for (const client of opened.splice(0)) client.destroy();
});

describe("CollabRooms", () => {
    test("syncs edits between members, including late joiners", async () => {
        const { connect } = setup();
        const alice = connect("alice");
        const bob = connect("bob");

        alice.client.doc.getText("code").insert(0, "int x;");
        await waitFor(() => bob.client.text() === "int x;");
        bob.client.doc.getText("code").insert(6, " int y;");
        await waitFor(() => alice.client.text() === "int x; int y;");

        const carol = connect("carol");
        await waitFor(() => carol.client.text() === "int x; int y;");
    });

    test("starts from the saved snapshot", async () => {
        const { site, connect } = setup();
        const saved = new Y.Doc();
        saved.getText("code").insert(0, "saved");
        site.rooms.get(ROOM)!.state = Y.encodeStateAsUpdate(saved);

        const alice = connect("alice");
        await waitFor(() => alice.client.text() === "saved");
    });

    test("closes connections to a room that no longer exists", async () => {
        const { connect } = setup();
        const alice = connect("alice", 4, "deleted-room");
        await waitFor(() => alice.closed.length > 0);
        expect(alice.closed[0]!.code).toBe(CLOSE_ROOM_GONE);
    });

    test("closes a room deleted while people are in it", async () => {
        const { site, rooms, connect } = setup();
        const alice = connect("alice");
        await waitFor(() => alice.client.gatewayState()?.host === "alice");

        // Deleted on the website (e.g. as inactive); the next report finds out.
        site.rooms.delete(ROOM);
        alice.client.doc.getText("code").insert(0, "lost");
        await waitFor(() => alice.closed.length > 0);
        expect(alice.closed[0]!.code).toBe(CLOSE_ROOM_GONE);
        await waitFor(() => rooms.size === 0);
        // Saved once (the 404), and not retried.
        await Bun.sleep(150);
        expect(site.of("snapshot")).toHaveLength(1);
    });

    test("a restarted gateway gets back edits made while it was down", async () => {
        // Before the restart: saved "saved".
        const before = setup();
        const alice = before.connect("alice");
        alice.client.doc.getText("code").insert(0, "saved");
        await waitFor(() => before.site.of("snapshot").length > 0);
        const snapshot = before.site.of("snapshot").at(-1) as Uint8Array;

        // Alice keeps typing while the gateway is down.
        const offline = new Y.Doc();
        Y.applyUpdate(offline, Y.encodeStateAsUpdate(alice.client.doc));
        offline.getText("code").insert(5, " offline");
        alice.leave();

        // After: a fresh gateway loads the snapshot; Alice's browser
        // reconnects with its copy, and both merge.
        const after = setup();
        after.site.rooms.get(ROOM)!.state = snapshot;
        const bob = after.connect("bob");
        await waitFor(() => bob.client.text() === "saved");
        const back = after.connect("alice");
        Y.applyUpdate(back.client.doc, Y.encodeStateAsUpdate(offline));
        await waitFor(() => bob.client.text() === "saved offline");

        await waitFor(() => {
            const saved = after.site.of("snapshot").at(-1);
            if (!saved) return false;
            const doc = new Y.Doc();
            Y.applyUpdate(doc, saved as Uint8Array);
            return doc.getText("code").toJSON() === "saved offline";
        });
    });

    test("asks clients to retry when the website is down", async () => {
        const { site, rooms, connect } = setup();
        site.failNextLoad();
        const first = connect("alice");
        await waitFor(() => first.closed.length > 0);
        expect(first.closed[0]!.code).toBe(CLOSE_TRY_AGAIN);

        // The retry gets a fresh room that loads.
        const retry = connect("alice");
        await waitFor(() => retry.client.gatewayState()?.host === "alice");
        expect(rooms.size).toBe(1);
    });

    test("reports who's connected, once per change", async () => {
        const { site, connect } = setup();
        const alice = connect("alice");
        await waitFor(() => site.of("presence").length === 1);
        const bob = connect("bob");
        const bobAgain = connect("bob");
        await waitFor(() => site.of("presence").length === 2);

        bobAgain.leave();
        bob.leave();
        alice.leave();
        await waitFor(() => site.of("presence").length === 4);
        expect(site.of("presence")).toEqual([
            ["alice"],
            ["alice", "bob"],
            ["alice"],
            [],
        ]);
    });

    test("saves a snapshot after edits, and when the room empties", async () => {
        const { site, rooms, connect } = setup();
        const alice = connect("alice");
        alice.client.doc.getText("code").insert(0, "draft");
        await waitFor(() => site.of("snapshot").length === 1);

        alice.client.doc.getText("code").insert(5, " 2");
        alice.leave();
        await waitFor(() => site.of("snapshot").length === 2);
        const doc = new Y.Doc();
        Y.applyUpdate(doc, site.of("snapshot")[1] as Uint8Array);
        expect(doc.getText("code").toString()).toBe("draft 2");
        await waitFor(() => rooms.size === 0);
    });

    test("doesn't save a room nobody edited", async () => {
        const { site, rooms, connect } = setup();
        const alice = connect("alice");
        await waitFor(() => alice.client.gatewayState() !== undefined);
        alice.leave();
        await waitFor(() => rooms.size === 0);
        expect(site.of("snapshot")).toEqual([]);
    });

    test("hands host control over after a grace period, and back", async () => {
        const { site, connect } = setup();
        const alice = connect("alice");
        const bob = connect("bob");
        await waitFor(() => bob.client.gatewayState()?.host === "alice");

        alice.leave();
        await waitFor(() => bob.client.gatewayState()?.host === "bob");
        await waitFor(() => site.of("host").length === 1);
        expect(site.of("host")).toEqual(["bob"]);

        const aliceAgain = connect("alice");
        await waitFor(() => bob.client.gatewayState()?.host === "alice");
        expect(aliceAgain.client.gatewayState()?.host).toBe("alice");
        await waitFor(() => site.of("host").length === 2);
        expect(site.of("host")).toEqual(["bob", "alice"]);
    });

    test("keeps the host through a quick reconnect", async () => {
        const { site, connect } = setup({ hostGraceMs: 100 });
        const alice = connect("alice");
        const bob = connect("bob");
        await waitFor(() => bob.client.gatewayState()?.host === "alice");

        alice.leave();
        connect("alice");
        await Bun.sleep(150);
        expect(bob.client.gatewayState()?.host).toBe("alice");
        expect(site.of("host")).toEqual([]);
    });

    test("replaces a stand-in host who's gone when members arrive", async () => {
        const { site, connect } = setup();
        site.rooms.get(ROOM)!.currentHostId = "bob";
        const carol = connect("carol");
        await waitFor(() => carol.client.gatewayState()?.host === "carol");
        await waitFor(() => site.of("host").length === 1);
        expect(site.of("host")).toEqual(["carol"]);
    });

    test("labels cursors with the signed-in name", async () => {
        const { connect } = setup();
        const alice = connect("alice");
        const bob = connect("bob");
        alice.client.awareness.setLocalState({
            user: { id: "bob", name: "Not Alice", color: "#f00" },
            cursor: 3,
        });
        const seen = await waitFor(() =>
            bob.client.awareness.getStates().get(alice.client.doc.clientID),
        );
        expect(seen).toEqual({
            user: { id: "alice", name: "alice's name", color: "#f00" },
            cursor: 3,
        });

        alice.leave();
        await waitFor(
            () =>
                !bob.client.awareness
                    .getStates()
                    .has(alice.client.doc.clientID),
        );
    });

    test("enforces room size, tabs per user and room count", async () => {
        const { connect } = setup({ maxRooms: 1, maxConnectionsPerUser: 2 });
        connect("alice", 2);
        connect("bob", 2);
        // Another tab for someone already here is fine; a third person isn't.
        expect(connect("bob", 2).closed).toEqual([]);
        expect(connect("carol", 2).closed[0]?.code).toBe(CLOSE_ROOM_FULL);
        expect(connect("bob", 2).closed[0]?.code).toBe(
            CLOSE_TOO_MANY_CONNECTIONS,
        );
        expect(connect("dave", 2, "room-2").closed[0]?.code).toBe(
            CLOSE_TRY_AGAIN,
        );
    });

    test("kicks one member, or everyone", async () => {
        const { site, rooms, connect } = setup();
        const alice = connect("alice");
        const bob = connect("bob");
        await waitFor(() => site.of("presence").length === 1);

        expect(rooms.kick(ROOM, "bob", CLOSE_REMOVED, "removed")).toBe(1);
        expect(bob.closed).toEqual([
            { code: CLOSE_REMOVED, reason: "removed" },
        ]);
        await waitFor(() => site.of("presence").length === 2);
        expect(site.of("presence").at(-1)).toEqual(["alice"]);

        // Messages they send afterwards are ignored.
        bob.client.doc.getText("code").insert(0, "late");
        await Bun.sleep(20);
        expect(alice.client.text()).toBe("");

        expect(rooms.kick(ROOM, undefined, CLOSE_ROOM_GONE, "deleted")).toBe(1);
        expect(alice.closed[0]?.code).toBe(CLOSE_ROOM_GONE);
        expect(rooms.kick("no-such-room", undefined, 4004, "deleted")).toBe(0);
    });

    test("saves every room on shutdown", async () => {
        const { site, rooms, connect } = setup();
        const alice = connect("alice");
        alice.client.doc.getText("code").insert(0, "unsaved");
        await waitFor(() => alice.client.gatewayState() !== undefined);

        await rooms.shutdown(1012, "restarting");
        expect(alice.closed[0]?.code).toBe(1012);
        expect(site.of("snapshot").length).toBe(1);
        expect(rooms.size).toBe(0);
    });
});
