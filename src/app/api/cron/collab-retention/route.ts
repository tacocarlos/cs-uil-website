import { timingSafeEqual } from "node:crypto";
import { env } from "~/env";
import { deleteInactiveRooms } from "~/server/collab-retention";

/**
 * The daily cleanup of collaborative rooms (src/server/collab-retention.ts).
 * Called by Vercel Cron (vercel.json) or any scheduler, with
 * `Authorization: Bearer $CRON_SECRET`. Not found while CRON_SECRET is unset.
 */
export async function GET(req: Request): Promise<Response> {
    const secret = env.CRON_SECRET;
    if (!secret) return new Response("Not found", { status: 404 });

    const given = Buffer.from(req.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return new Response("Unauthorized", { status: 401 });
    }

    const result = await deleteInactiveRooms();
    return Response.json(result);
}
