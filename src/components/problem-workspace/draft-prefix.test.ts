import { expect, test } from "vitest";
import { draftPrefix } from "./draft-prefix";

const session = (id: string, impersonatedBy: string | null) => ({
    user: { id },
    session: { impersonatedBy },
});

test("drafts are the browser's own unless acting as someone", () => {
    expect(draftPrefix(null, "problem-1")).toBe("problem-1");
    expect(draftPrefix(session("a", null), "problem-1")).toBe("problem-1");
});

test("each user acted as has their own drafts", () => {
    const a = draftPrefix(session("a", "teacher"), "problem-1");
    const b = draftPrefix(session("b", "teacher"), "problem-1");
    expect(new Set([a, b, "problem-1"]).size).toBe(3);
});
