import { describe, expect, test } from "vitest";
import { practicePoints } from "~/lib/problems/scoring";
import { planCredits } from "./collab-submit";

describe("planCredits", () => {
    const none = new Map<string, { attempts: number; solved: boolean }>();

    test("counts for everyone connected, the submitter included", () => {
        const credits = planCredits({
            credit: "connected",
            submitterId: "host",
            connectedIds: ["ben", "cal"],
            history: none,
            accepted: true,
        });
        expect(credits.map((c) => c.userId)).toEqual(["host", "ben", "cal"]);
        expect(credits.every((c) => c.attemptNumber === 1)).toBe(true);
        expect(credits[0]!.points).toBe(practicePoints(1));
    });

    test("the submitter counts even before presence catches up", () => {
        const credits = planCredits({
            credit: "connected",
            submitterId: "host",
            connectedIds: [],
            history: none,
            accepted: false,
        });
        expect(credits).toEqual([
            { userId: "host", attemptNumber: 1, points: 0 },
        ]);
    });

    test("only the submitter, under credit: submitter", () => {
        const credits = planCredits({
            credit: "submitter",
            submitterId: "host",
            connectedIds: ["ben"],
            history: none,
            accepted: true,
        });
        expect(credits.map((c) => c.userId)).toEqual(["host"]);
    });

    test("each member's own attempt count; solvers are left out", () => {
        const credits = planCredits({
            credit: "connected",
            submitterId: "host",
            connectedIds: ["host", "ben", "cal"],
            history: new Map([
                ["ben", { attempts: 2, solved: false }],
                ["cal", { attempts: 1, solved: true }],
            ]),
            accepted: true,
        });
        expect(credits).toEqual([
            { userId: "host", attemptNumber: 1, points: practicePoints(1) },
            { userId: "ben", attemptNumber: 3, points: practicePoints(3) },
        ]);
    });
});
