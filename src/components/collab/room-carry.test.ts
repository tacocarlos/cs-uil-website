import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import { WHITEBOARD_KEY } from "~/components/whiteboard/whiteboard-sync";
import { seededKey, textKey } from "./collab-code";
import { seedRoom, type RoomCarry } from "./room-carry";

const element = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "rectangle",
    version: 1,
    versionNonce: 1,
    ...extra,
});

const carry: RoomCarry = {
    languageId: "python",
    code: "print('mine')",
    board: [
        element("a"),
        element("gone", { isDeleted: true }),
        element("pic", { type: "image" }),
    ],
};

describe("seedRoom", () => {
    test("a new room starts from the carried code and board", () => {
        const doc = new Y.Doc();
        expect(seedRoom(doc, carry)).toBe(true);
        const meta = doc.getMap("meta");
        expect(meta.get("language")).toBe("python");
        expect(meta.get(seededKey("python"))).toBe(true);
        expect(doc.getText(textKey("python")).toJSON()).toBe("print('mine')");
        // Deleted and blocked elements are left behind.
        expect([...doc.getMap(WHITEBOARD_KEY).keys()]).toEqual(["a"]);
    });

    test("the board gets copies, not the carried objects", () => {
        const doc = new Y.Doc();
        seedRoom(doc, carry);
        expect(doc.getMap(WHITEBOARD_KEY).get("a")).not.toBe(carry.board[0]);
    });

    test("empty code leaves room for the starter", () => {
        const doc = new Y.Doc();
        seedRoom(doc, { ...carry, code: "  \n" });
        expect(doc.getText(textKey("python")).length).toBe(0);
        expect(doc.getMap("meta").get(seededKey("python"))).toBeUndefined();
        expect(doc.getMap("meta").get("language")).toBe("python");
    });

    test("a room that already has a language is left alone", () => {
        const doc = new Y.Doc();
        doc.getMap("meta").set("language", "java");
        expect(seedRoom(doc, carry)).toBe(false);
        expect(doc.getText(textKey("python")).length).toBe(0);
        expect(doc.getMap(WHITEBOARD_KEY).size).toBe(0);
    });
});
