import { env } from "~/env";
import { gatewayEventSchema } from "~/lib/collab/gateway-events";
import {
    SIGNATURE_HEADER,
    verifyRequest,
} from "~/lib/collab/gateway-signature";
import { handleGatewayEvent } from "~/server/collab-gateway";

/**
 * Callbacks from the LSP gateway about live collaborative rooms: loading a
 * room, snapshots, presence and host handoffs. Signed with the shared
 * gateway secret; see src/server/collab-gateway.ts.
 */
export async function POST(req: Request): Promise<Response> {
    const secret = env.LSP_GATEWAY_SECRET;
    if (!secret) return new Response("Not found", { status: 404 });

    const body = await req.text();
    if (!verifyRequest(req.headers.get(SIGNATURE_HEADER), body, secret)) {
        return new Response("Bad signature", { status: 401 });
    }

    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return new Response("Bad request", { status: 400 });
    }
    const event = gatewayEventSchema.safeParse(json);
    if (!event.success) return new Response("Bad request", { status: 400 });

    const result = await handleGatewayEvent(event.data);
    return result.status === 200
        ? Response.json(result.body)
        : new Response(null, { status: result.status });
}
