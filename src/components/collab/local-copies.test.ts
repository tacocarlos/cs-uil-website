import { describe, expect, test } from "vitest";
import { LOCAL_COPY_DAYS, staleCopies } from "./local-copies";

const DAY = 24 * 60 * 60 * 1000;

describe("staleCopies", () => {
    const now = 100 * DAY;
    const opened = {
        recent: now - DAY,
        old: now - (LOCAL_COPY_DAYS + 1) * DAY,
        left: now - DAY,
    };

    test("copies not opened in 30 days", () => {
        expect(staleCopies(opened, null, now)).toEqual(["old"]);
    });

    test("and rooms the user is no longer in", () => {
        expect(
            staleCopies(opened, new Set(["recent", "old"]), now).sort(),
        ).toEqual(["left", "old"]);
    });
});
