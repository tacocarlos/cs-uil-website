import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import {
    createWhiteboardSync,
    LOCAL_ORIGIN,
    supersedes,
    type SyncedElement,
} from "./whiteboard-sync";

function el(
    id: string,
    version: number,
    versionNonce = 1,
    type = "rectangle",
): SyncedElement {
    return { id, type, version, versionNonce };
}

/** Two copies of a room's document, wired together like the gateway would. */
function pair() {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.on("update", (u: Uint8Array) => Y.applyUpdate(b, u, "remote"));
    b.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin !== "remote") Y.applyUpdate(a, u, "remote");
    });
    return { a, b };
}

describe("supersedes", () => {
    test("the higher version wins, then the lower nonce", () => {
        expect(supersedes(el("x", 2), undefined)).toBe(true);
        expect(supersedes(el("x", 3), el("x", 2))).toBe(true);
        expect(supersedes(el("x", 2), el("x", 3))).toBe(false);
        expect(supersedes(el("x", 2, 5), el("x", 2, 9))).toBe(true);
        expect(supersedes(el("x", 2, 9), el("x", 2, 5))).toBe(false);
        expect(supersedes(el("x", 2, 5), el("x", 2, 5))).toBe(false);
    });
});

describe("createWhiteboardSync", () => {
    test("teammates see each other's shapes", () => {
        const { a, b } = pair();
        const syncA = createWhiteboardSync(a.getMap<SyncedElement>("wb"));
        const syncB = createWhiteboardSync(b.getMap<SyncedElement>("wb"));

        syncA.push([el("box", 1)]);
        expect(syncB.remote()).toEqual([el("box", 1)]);

        syncB.push([el("box", 2), el("line", 1, 1, "line")]);
        expect(
            syncA
                .remote()
                .map((e) => [e.id, e.version])
                .sort(),
        ).toEqual([
            ["box", 2],
            ["line", 1],
        ]);
    });

    test("only writes what changed, marked as local", () => {
        const doc = new Y.Doc();
        const sync = createWhiteboardSync(doc.getMap<SyncedElement>("wb"));
        const origins: unknown[] = [];
        doc.on("afterTransaction", (t: Y.Transaction) =>
            origins.push(t.origin),
        );

        sync.push([el("box", 1)]);
        sync.push([el("box", 1)]); // unchanged: no write
        sync.push([el("box", 2)]);
        expect(origins).toEqual([LOCAL_ORIGIN, LOCAL_ORIGIN]);
    });

    test("never stores an older copy over a newer one", () => {
        const doc = new Y.Doc();
        const map = doc.getMap<SyncedElement>("wb");
        map.set("box", el("box", 5));
        createWhiteboardSync(map).push([el("box", 3)]);
        expect(map.get("box")!.version).toBe(5);
    });

    test("conflicting edits settle on the same element everywhere", () => {
        const { a, b } = pair();
        const mapA = a.getMap<SyncedElement>("wb");
        const mapB = b.getMap<SyncedElement>("wb");
        const syncA = createWhiteboardSync(mapA);
        const syncB = createWhiteboardSync(mapB);

        // Both edited version 1 into a version 2 at once.
        syncA.push([el("box", 2, 9)]);
        syncB.push([el("box", 2, 4)]);
        expect(mapA.get("box")).toEqual(el("box", 2, 4));
        expect(mapB.get("box")).toEqual(el("box", 2, 4));
    });

    test("keeps up with elements edited in place, as Excalidraw does", () => {
        const doc = new Y.Doc();
        const map = doc.getMap<SyncedElement & { width: number }>("wb");
        const sync = createWhiteboardSync(map);
        // What a teammate (or the saved copy) receives: the updates sent.
        const teammate = new Y.Doc();
        doc.on("update", (u: Uint8Array) => Y.applyUpdate(teammate, u));
        const theirs = () => teammate.getMap("wb").get("box");

        // Drawing a box: the same object grows, its version bumped each time.
        const box = { ...el("box", 1), width: 0 };
        sync.push([box]);
        box.width = 120;
        box.version = 2;
        sync.push([box]);
        expect(theirs()).toMatchObject({ version: 2, width: 120 });

        // Editing an element the board got from the map is sent too.
        const [fromMap] = sync.remote();
        fromMap!.width = 999;
        fromMap!.version = 3;
        sync.push([fromMap!]);
        expect(theirs()).toMatchObject({ version: 3, width: 999 });
    });

    test("images and embeds are neither stored nor shown", () => {
        const doc = new Y.Doc();
        const map = doc.getMap<SyncedElement>("wb");
        const sync = createWhiteboardSync(map);
        sync.push([el("pic", 1, 1, "image"), el("site", 1, 1, "embeddable")]);
        expect(map.size).toBe(0);

        // Even if a modified client stores one.
        map.set("frame", el("frame", 1, 1, "iframe"));
        expect(sync.remote()).toEqual([]);
    });
});
