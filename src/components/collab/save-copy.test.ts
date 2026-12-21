import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import { WHITEBOARD_KEY } from "~/components/whiteboard/whiteboard-sync";
import { textKey } from "./collab-code";
import { copyTarget, replaceBoard, snapshotRoom } from "./save-copy";

const element = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "rectangle",
    version: 1,
    versionNonce: 1,
    ...extra,
});

describe("snapshotRoom", () => {
    test("nothing before the room has a language", () => {
        expect(snapshotRoom(new Y.Doc())).toBeNull();
    });

    test("the current language's code and the live board", () => {
        const doc = new Y.Doc();
        doc.getMap("meta").set("language", "java");
        doc.getText(textKey("java")).insert(0, "class Main {}");
        doc.getText(textKey("python")).insert(0, "other");
        const board = doc.getMap(WHITEBOARD_KEY);
        board.set("a", element("a"));
        board.set("b", element("b", { isDeleted: true }));

        const copy = snapshotRoom(doc)!;
        expect(copy.languageId).toBe("java");
        expect(copy.code).toBe("class Main {}");
        expect(copy.board.map((e) => e.id)).toEqual(["a"]);
        // Copies: later edits in the room don't change the snapshot.
        expect(copy.board[0]).not.toBe(board.get("a"));
    });
});

describe("replaceBoard", () => {
    test("the old drawing goes; the copy's elements come in", () => {
        const doc = new Y.Doc();
        const map = doc.getMap<ReturnType<typeof element>>(WHITEBOARD_KEY);
        map.set("old", element("old"));
        replaceBoard(map, [element("new")]);
        expect([...map.keys()]).toEqual(["new"]);
    });
});

describe("copyTarget", () => {
    test("a problem's practice page, or the sandbox", () => {
        expect(copyTarget({ id: 12, name: "Asa" })).toEqual({
            storagePrefix: "problem-12",
            label: "your editor for Asa",
            href: "/resources/past-problem/12",
        });
        expect(copyTarget(null).storagePrefix).toBe("sandbox");
    });
});
