/**
 * While a teacher views the site as a student, every tRPC mutation is
 * refused except the few in VIEW_ONLY_MUTATIONS. Refusal happens before
 * input parsing and the procedure body, so nothing reaches the database.
 */
import { describe, expect, test, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { VIEW_ONLY_MESSAGE, VIEW_ONLY_MUTATIONS } from "~/lib/auth/acting";

vi.mock("~/server/acting", () => ({
    isViewOnly: async (session: { impersonatedBy?: string | null }) =>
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

/** The error from calling a mutation without input. */
async function errorFrom(impersonatedBy: string | null, path: string) {
    const caller = createCaller({
        headers: new Headers(),
        session: {
            user: { id: "student", role: "student" },
            session: { id: "s", userId: "student", impersonatedBy },
        } as never,
        // Teaches, so only the view-only check can refuse.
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
    return group[name]!(undefined).then(
        () => null,
        (error: unknown) => error,
    );
}

describe("view-only sessions", () => {
    test("allowed mutations exist", () => {
        expect(mutations).toEqual(
            expect.arrayContaining([...VIEW_ONLY_MUTATIONS]),
        );
    });

    test.each(mutations.filter((p) => !VIEW_ONLY_MUTATIONS.has(p)))(
        "%s is refused",
        async (path) => {
            const error = await errorFrom("teacher", path);
            expect(error).toBeInstanceOf(TRPCError);
            expect((error as TRPCError).message).toBe(VIEW_ONLY_MESSAGE);
        },
    );

    test("a site admin acting as someone isn't view-only", async () => {
        const error = await errorFrom("site-admin", "execute.submitCode");
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
    });
});
