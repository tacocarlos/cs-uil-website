/**
 * While a teacher acts as a student, every tRPC mutation is
 * refused except the few in PRACTICE_ONLY_MUTATIONS. Refusal happens before
 * input parsing and the procedure body, so nothing reaches the database.
 */
import { describe, expect, test, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import {
    PRACTICE_ONLY_MESSAGE,
    PRACTICE_ONLY_MUTATIONS,
} from "~/lib/auth/acting";

vi.mock("~/server/acting", () => ({
    isPracticeOnly: async (session: { impersonatedBy?: string | null }) =>
        session.impersonatedBy === "teacher",
    endActingBy: async () => undefined,
    mayActAs: async () => ({ allowed: false, reason: "" }),
    recordActingEnded: async () => undefined,
}));

const { appRouter, createCaller } = await import("./root");

const mutations = Object.entries(
    appRouter._def.procedures as unknown as Record<
        string,
        { _def: { type: string } }
    >,
)
    .filter(([, procedure]) => procedure._def.type === "mutation")
    .map(([path]) => path);

/** The error from calling a mutation, by default without input. */
async function errorFrom(
    impersonatedBy: string | null,
    path: string,
    input?: unknown,
) {
    const caller = createCaller({
        headers: new Headers(),
        session: {
            user: { id: "student", role: "student" },
            session: { id: "s", userId: "student", impersonatedBy },
        } as never,
        // Teaches, so only the practice-only check can refuse.
        getActiveMembership: async () => ({
            organizationId: "school",
            role: "owner" as const,
        }),
    });
    const [namespace, name] = path.split(".") as [string, string];
    const group = caller[namespace as keyof typeof caller] as unknown as Record<
        string,
        (input?: unknown) => Promise<unknown>
    >;
    return group[name]!(input).then(
        () => null,
        (error: unknown) => error,
    );
}

describe("practice-only sessions", () => {
    test("allowed mutations exist", () => {
        expect(mutations).toEqual(
            expect.arrayContaining([...PRACTICE_ONLY_MUTATIONS]),
        );
    });

    test.each(mutations.filter((p) => !PRACTICE_ONLY_MUTATIONS.has(p)))(
        "%s is refused",
        async (path) => {
            const error = await errorFrom("teacher", path);
            expect(error).toBeInstanceOf(TRPCError);
            expect((error as TRPCError).message).toBe(PRACTICE_ONLY_MESSAGE);
        },
    );

    test("running and submitting practice code passes the check", async () => {
        for (const path of ["execute.runCode", "execute.submitCode"]) {
            const error = await errorFrom("teacher", path);
            expect((error as TRPCError).code).toBe("BAD_REQUEST");
        }
    });

    test("running code in a room is refused", async () => {
        const error = await errorFrom("teacher", "execute.runCode", {
            code: "",
            input: "",
            languageId: "71",
            roomId: "room",
        });
        expect((error as TRPCError).message).toBe(PRACTICE_ONLY_MESSAGE);
    });

    test("a site admin acting as someone isn't limited", async () => {
        const error = await errorFrom(
            "site-admin",
            "user.toggleLeaderboardVisibility",
        );
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
    });
});
