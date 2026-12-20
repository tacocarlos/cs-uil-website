import { beforeEach, describe, expect, test, vi } from "vitest";

const env = vi.hoisted(() => ({
    CRON_SECRET: undefined as string | undefined,
}));
const cleanup = vi.hoisted(() => vi.fn(async () => ({ rooms: 2 })));
vi.mock("~/env", () => ({ env }));
vi.mock("~/server/collab-retention", () => ({ deleteInactiveRooms: cleanup }));

const { GET } = await import("./route");

const SECRET = "a-long-enough-cron-secret";

function call(authorization?: string) {
    return GET(
        new Request("http://localhost/api/cron/collab-retention", {
            headers: authorization ? { authorization } : {},
        }),
    );
}

describe("GET /api/cron/collab-retention", () => {
    beforeEach(() => {
        cleanup.mockClear();
        env.CRON_SECRET = SECRET;
    });

    test("is off without CRON_SECRET", async () => {
        env.CRON_SECRET = undefined;
        expect((await call(`Bearer ${SECRET}`)).status).toBe(404);
        expect(cleanup).not.toHaveBeenCalled();
    });

    test.each([undefined, "Bearer wrong", SECRET, `Bearer ${SECRET}x`])(
        "refuses authorization %s",
        async (authorization) => {
            expect((await call(authorization)).status).toBe(401);
            expect(cleanup).not.toHaveBeenCalled();
        },
    );

    test("runs the cleanup with the secret", async () => {
        const res = await call(`Bearer ${SECRET}`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ rooms: 2 });
        expect(cleanup).toHaveBeenCalledOnce();
    });
});
