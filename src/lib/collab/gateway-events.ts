import { z } from "zod";

/** Snapshots past this size (base64) are refused. */
export const MAX_SNAPSHOT_BASE64_LENGTH = 8 * 1024 * 1024;

/**
 * Calls from the gateway about live collaborative rooms
 * (`POST /api/collab/events`). Mirrors `CollabEvent` in
 * `lsp-gateway/src/website.ts`.
 */
export const gatewayEventSchema = z.discriminatedUnion("type", [
    /** The room's saved state, when the first person connects. */
    z.object({ type: z.literal("load"), roomId: z.string().min(1) }),
    /** The shared document (Yjs update, base64). */
    z.object({
        type: z.literal("snapshot"),
        roomId: z.string().min(1),
        state: z.base64().max(MAX_SNAPSHOT_BASE64_LENGTH),
    }),
    /** Everyone connected right now. */
    z.object({
        type: z.literal("presence"),
        roomId: z.string().min(1),
        userIds: z.array(z.string().min(1)).max(64),
    }),
    /** Who has host control now. */
    z.object({
        type: z.literal("host"),
        roomId: z.string().min(1),
        userId: z.string().min(1),
    }),
]);

export type GatewayEvent = z.infer<typeof gatewayEventSchema>;

/** Why the website asks the gateway to disconnect someone. */
export type KickReason = "removed" | "left" | "deleted";

/**
 * The gateway's HTTP base URL from its WebSocket URL (LSP_GATEWAY_URL),
 * e.g. wss://lsp.example.com → https://lsp.example.com.
 */
export function gatewayHttpUrl(webSocketUrl: string): string {
    const url = new URL(webSocketUrl);
    url.protocol = url.protocol === "ws:" ? "http:" : "https:";
    return url.toString().replace(/\/+$/, "");
}
