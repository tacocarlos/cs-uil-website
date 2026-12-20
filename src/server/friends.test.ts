import { describe, expect, test } from "vitest";
import { ASK_AGAIN_AFTER_DAYS, decideRequest, relationFor } from "./friends";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date(100 * DAY);

function pair(
    requesterId: string,
    addresseeId: string,
    status: "pending" | "accepted" | "declined",
    respondedDaysAgo?: number,
) {
    return {
        requesterId,
        addresseeId,
        status,
        respondedAt:
            respondedDaysAgo === undefined
                ? null
                : new Date(now.getTime() - respondedDaysAgo * DAY),
    };
}

describe("relationFor", () => {
    test("from each side", () => {
        expect(relationFor(undefined, "me", now)).toEqual({ kind: "none" });
        expect(relationFor(pair("me", "ana", "accepted"), "me", now)).toEqual({
            kind: "friends",
        });
        expect(relationFor(pair("me", "ana", "pending"), "me", now)).toEqual({
            kind: "outgoing",
        });
        expect(relationFor(pair("ana", "me", "pending"), "me", now)).toEqual({
            kind: "incoming",
        });
    });

    test("a declined request makes the sender wait, not the decliner", () => {
        const declined = pair("me", "ana", "declined", 1);
        expect(relationFor(declined, "me", now)).toEqual({
            kind: "declined",
            askAgainAt: new Date(
                now.getTime() + (ASK_AGAIN_AFTER_DAYS - 1) * DAY,
            ),
        });
        expect(relationFor(declined, "ana", now)).toEqual({ kind: "none" });

        const longAgo = pair("me", "ana", "declined", ASK_AGAIN_AFTER_DAYS + 1);
        expect(relationFor(longAgo, "me", now)).toEqual({ kind: "none" });
    });
});

describe("decideRequest", () => {
    test("new, repeated, and mutual requests", () => {
        expect(decideRequest(undefined, "me", now)).toBe("create");
        expect(decideRequest(pair("me", "ana", "pending"), "me", now)).toBe(
            "already-requested",
        );
        expect(decideRequest(pair("ana", "me", "pending"), "me", now)).toBe(
            "accept",
        );
        expect(decideRequest(pair("me", "ana", "accepted"), "me", now)).toBe(
            "already-friends",
        );
    });

    test("after a decline", () => {
        // Asking again too soon.
        expect(
            decideRequest(pair("me", "ana", "declined", 1), "me", now),
        ).toEqual({
            wait: new Date(now.getTime() + (ASK_AGAIN_AFTER_DAYS - 1) * DAY),
        });
        // The one who declined changed their mind.
        expect(
            decideRequest(pair("me", "ana", "declined", 1), "ana", now),
        ).toBe("renew");
        // Long enough later.
        expect(
            decideRequest(
                pair("me", "ana", "declined", ASK_AGAIN_AFTER_DAYS + 1),
                "me",
                now,
            ),
        ).toBe("renew");
    });
});
