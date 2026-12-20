import { describe, expect, test } from "vitest";
import {
    boardPointersFrom,
    colorFor,
    cursorStyles,
    hostFrom,
    peersFrom,
} from "./presence";

const states = new Map<number, Record<string, unknown>>([
    [1, { gateway: true, host: "bob" }],
    [2, { user: { id: "bob", name: "Bob", color: "javascript:evil" } }],
    [3, { user: { id: "alice", name: "Alice" }, selection: {} }],
    [4, { user: { id: "bob", name: "Bob" } }],
    [5, { cursor: 1 }],
]);

describe("presence", () => {
    test("finds the host from the gateway's state", () => {
        expect(hostFrom(states)).toBe("bob");
        expect(hostFrom(new Map())).toBeUndefined();
    });

    test("lists each user once, with a colour from their id", () => {
        expect(peersFrom(states)).toEqual([
            { userId: "alice", name: "Alice", color: colorFor("alice") },
            { userId: "bob", name: "Bob", color: colorFor("bob") },
        ]);
        expect(colorFor("bob")).toMatch(/^#[0-9a-f]{6}$/);
    });

    test("styles other people's cursors, escaping names", () => {
        const css = cursorStyles(
            new Map([
                [7, { user: { id: "me", name: "Me" } }],
                [
                    8,
                    { user: { id: "x", name: 'Eve"; } body { display: none' } },
                ],
            ]),
            7,
        );
        expect(css).not.toContain("yRemoteSelection-7");
        expect(css).toContain(".yRemoteSelectionHead-8::after");
        expect(css).not.toContain('Eve";');
        expect(css).toContain("Eve\\22 ");
    });
});

describe("boardPointersFrom", () => {
    test("teammates on the whiteboard, not this tab", () => {
        const states = new Map<number, Record<string, unknown>>([
            [
                1,
                {
                    user: { id: "me", name: "Me" },
                    boardPointer: { x: 1, y: 2 },
                },
            ],
            [
                2,
                {
                    user: { id: "ana", name: "Ana" },
                    boardPointer: { x: 5, y: 6 },
                },
            ],
            [3, { user: { id: "ben", name: "Ben" }, boardPointer: null }],
            [4, { user: { id: "cal", name: "Cal" } }],
            [
                5,
                {
                    user: { id: "dee", name: "Dee" },
                    boardPointer: { x: "1", y: 2 },
                },
            ],
            [6, { gateway: true, host: "me" }],
        ]);
        expect([...boardPointersFrom(states, 1)]).toEqual([
            [
                "2",
                {
                    name: "Ana",
                    color: colorFor("ana"),
                    pointer: { x: 5, y: 6 },
                },
            ],
        ]);
    });
});
