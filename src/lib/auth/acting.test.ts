import { describe, expect, test } from "vitest";
import { decideActing, type ActingRequest } from "./acting";

const teacher = { id: "t", siteAdmin: false, teachesAt: "school" };
const admin = { id: "a", siteAdmin: true, teachesAt: null };
const student = {
    id: "s",
    siteAdmin: false,
    banned: false,
    teaches: false,
    studentAt: ["school"],
};
const allowed = (
    actor: ActingRequest["actor"],
    target: Partial<ActingRequest["target"]> = {},
) => decideActing({ actor, target: { ...student, ...target } }).allowed;

describe("decideActing", () => {
    test("teachers view their school's students, in that school", () => {
        expect(
            decideActing({
                actor: teacher,
                target: { ...student, studentAt: ["other", "school"] },
            }),
        ).toEqual({
            allowed: true,
            practiceOnly: true,
            organizationId: "school",
        });
    });

    test("teachers can't act as anyone who isn't a current student", () => {
        expect(allowed(teacher, { studentAt: [] })).toBe(false);
        expect(allowed(teacher, { studentAt: ["other"] })).toBe(false);
    });

    test("teachers can't gain access through a student", () => {
        expect(allowed(teacher, { teaches: true })).toBe(false);
        expect(allowed(teacher, { siteAdmin: true })).toBe(false);
    });

    test("students and users without a school can't act as anyone", () => {
        expect(allowed({ ...teacher, teachesAt: null })).toBe(false);
    });

    test("site admins act as anyone, with full access", () => {
        for (const target of [
            {},
            { studentAt: [] },
            { teaches: true },
            { siteAdmin: true },
        ]) {
            expect(
                decideActing({
                    actor: admin,
                    target: { ...student, ...target },
                }),
            ).toEqual({
                allowed: true,
                practiceOnly: false,
                organizationId: null,
            });
        }
    });

    test("nobody acts as themselves or a banned user", () => {
        expect(allowed(admin, { id: "a" })).toBe(false);
        expect(allowed(admin, { banned: true })).toBe(false);
        expect(allowed(teacher, { banned: true })).toBe(false);
    });
});
