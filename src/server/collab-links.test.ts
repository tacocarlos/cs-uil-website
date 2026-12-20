import { describe, expect, test } from "vitest";
import { decideLinkJoin, newJoinCode, sameJoinCode } from "./collab-links";

describe("join codes", () => {
    test("are URL-safe and differ each time", () => {
        const code = newJoinCode();
        expect(code).toMatch(/^[\w-]{16}$/);
        expect(newJoinCode()).not.toBe(code);
    });

    test("match only the current code", () => {
        expect(sameJoinCode("abc", "abc")).toBe(true);
        expect(sameJoinCode("abc", "abd")).toBe(false);
        expect(sameJoinCode("abc", "abcd")).toBe(false);
        expect(sameJoinCode(null, "")).toBe(false);
    });
});

describe("decideLinkJoin", () => {
    const base = {
        rules: { join: "invited", maxParticipants: 3 },
        codeMatches: true,
        isMember: false,
        inviteStatus: undefined,
        memberCount: 1,
    } as const;

    test("joins with the right code and room to spare", () => {
        expect(decideLinkJoin(base)).toBe("join");
        // An open or declined invite doesn't get in the way.
        expect(decideLinkJoin({ ...base, inviteStatus: "pending" })).toBe(
            "join",
        );
        expect(decideLinkJoin({ ...base, inviteStatus: "declined" })).toBe(
            "join",
        );
    });

    test("a wrong code, or a contest room, is invalid", () => {
        expect(decideLinkJoin({ ...base, codeMatches: false })).toBe("invalid");
        expect(
            decideLinkJoin({
                ...base,
                rules: { join: "contest-team", maxParticipants: 3 },
            }),
        ).toBe("invalid");
    });

    test("members, removed people, and full rooms", () => {
        expect(decideLinkJoin({ ...base, isMember: true })).toBe(
            "already-member",
        );
        expect(decideLinkJoin({ ...base, inviteStatus: "revoked" })).toBe(
            "removed",
        );
        expect(decideLinkJoin({ ...base, memberCount: 3 })).toBe("full");
    });
});
