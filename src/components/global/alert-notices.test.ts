import { describe, expect, test } from "vitest";
import { noticeFor } from "./alert-notices";

const base = { id: 1, content: "Hello", redirectUrl: "/x" };

describe("noticeFor", () => {
    test("room invites offer to join", () => {
        expect(
            noticeFor({
                ...base,
                metadata: { kind: "room-invite", roomId: "r1", invitedBy: "u" },
            }),
        ).toEqual({ text: "Hello", action: { kind: "join", roomId: "r1" } });
    });

    test("friend requests open the friends page", () => {
        expect(
            noticeFor({
                ...base,
                redirectUrl: "/friends",
                metadata: { kind: "friend-request", fromUserId: "u" },
            }),
        ).toEqual({
            text: "Hello",
            action: { kind: "open", label: "View", href: "/friends" },
        });
    });

    test("accepted requests just say so", () => {
        expect(
            noticeFor({
                ...base,
                metadata: { kind: "friend-accepted", userId: "u" },
            }),
        ).toEqual({ text: "Hello", action: null });
    });

    test("other alerts stay in the bell", () => {
        expect(
            noticeFor({
                ...base,
                metadata: { kind: "user-feature-request", featureRequestId: 3 },
            }),
        ).toBeNull();
        expect(noticeFor({ ...base, metadata: null })).toBeNull();
    });
});
