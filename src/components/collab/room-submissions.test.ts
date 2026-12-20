import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import {
    announceSubmission,
    describeSubmission,
    FRESH_NOTICE_MS,
    freshNotices,
    watchSubmissions,
    type SubmissionNotice,
} from "./room-submissions";

describe("room submissions", () => {
    test("teammates hear about a submission", () => {
        const host = new Y.Doc();
        const member = new Y.Doc();
        host.on("update", (update: Uint8Array) =>
            Y.applyUpdate(member, update, "remote"),
        );

        const heard: SubmissionNotice[][] = [];
        const stop = watchSubmissions(member, (all) => heard.push(all));
        announceSubmission(host, "sub-1", 1000);
        stop();
        announceSubmission(host, "sub-2", 2000);

        expect(heard).toEqual([[], [{ id: "sub-1", at: 1000 }]]);
    });

    test("only new, recent notices are fresh", () => {
        const now = 10 * FRESH_NOTICE_MS;
        const seen = new Set<string>();
        const old = { id: "old", at: now - FRESH_NOTICE_MS - 1 };
        const recent = { id: "recent", at: now - 1000 };

        expect(freshNotices([old, recent], seen, now)).toEqual([recent]);
        // Already seen, and the old one stays seen too.
        expect(freshNotices([old, recent], seen, now)).toEqual([]);

        const next = { id: "next", at: now };
        expect(freshNotices([old, recent, next], seen, now)).toEqual([next]);
    });
});

describe("describeSubmission", () => {
    const base = {
        submittedBy: "Ana",
        credited: [
            { userId: "a", name: "Ana" },
            { userId: "b", name: "Ben" },
        ],
    };

    test("accepted", () => {
        expect(
            describeSubmission({
                ...base,
                accepted: true,
                status: { id: 3, description: "Accepted" },
            }),
        ).toBe("Ana submitted for the room: Accepted\nCounted for: Ana, Ben");
    });

    test("ran fine but the output was wrong", () => {
        expect(
            describeSubmission({
                ...base,
                accepted: false,
                status: { id: 3, description: "Accepted" },
            }),
        ).toMatch(/: Wrong answer\n/);
    });

    test("compile error, counted for nobody", () => {
        expect(
            describeSubmission({
                ...base,
                credited: [],
                accepted: false,
                status: { id: 6, description: "Compilation Error" },
            }),
        ).toBe(
            "Ana submitted for the room: Compilation Error\n" +
                "Not counted for anyone: everyone here had already solved it.",
        );
    });
});
