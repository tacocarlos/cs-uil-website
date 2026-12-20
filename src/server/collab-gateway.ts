import { and, eq, inArray, notInArray } from "drizzle-orm";
import { env } from "~/env";
import { db } from "~/server/db";
import { collabMember, collabRoom } from "~/server/db/schema/collab";
import {
    gatewayHttpUrl,
    type GatewayEvent,
    type KickReason,
} from "~/lib/collab/gateway-events";
import { SIGNATURE_HEADER, signRequest } from "~/lib/collab/gateway-signature";

/**
 * The website's half of live collaborative rooms: storing what the gateway
 * reports (snapshots, presence, host handoffs), and asking it to disconnect
 * people. The gateway owns what's live; the database is the record.
 */

type EventResult = { status: 200; body: unknown } | { status: 204 | 404 | 409 };

/** Applies one gateway event. 404 means the room no longer exists. */
export async function handleGatewayEvent(
    event: GatewayEvent,
): Promise<EventResult> {
    const now = new Date();
    switch (event.type) {
        case "load": {
            const [room] = await db
                .update(collabRoom)
                .set({ lastActiveAt: now })
                .where(eq(collabRoom.id, event.roomId))
                .returning({
                    state: collabRoom.state,
                    hostId: collabRoom.hostId,
                    currentHostId: collabRoom.currentHostId,
                });
            if (!room) return { status: 404 };
            return {
                status: 200,
                body: {
                    state: room.state?.toString("base64") ?? null,
                    hostId: room.hostId,
                    currentHostId: room.currentHostId,
                },
            };
        }

        case "snapshot": {
            const [room] = await db
                .update(collabRoom)
                .set({
                    state: Buffer.from(event.state, "base64"),
                    stateUpdatedAt: now,
                    lastActiveAt: now,
                })
                .where(eq(collabRoom.id, event.roomId))
                .returning({ id: collabRoom.id });
            return { status: room ? 204 : 404 };
        }

        case "presence": {
            return db.transaction(async (tx) => {
                const [room] = await tx
                    .update(collabRoom)
                    .set({ lastActiveAt: now })
                    .where(eq(collabRoom.id, event.roomId))
                    .returning({ id: collabRoom.id });
                if (!room) return { status: 404 };
                if (event.userIds.length > 0) {
                    await tx
                        .update(collabMember)
                        .set({ connected: true, lastSeenAt: now })
                        .where(
                            and(
                                eq(collabMember.roomId, room.id),
                                inArray(collabMember.userId, event.userIds),
                            ),
                        );
                }
                await tx
                    .update(collabMember)
                    .set({ connected: false, lastSeenAt: now })
                    .where(
                        and(
                            eq(collabMember.roomId, room.id),
                            eq(collabMember.connected, true),
                            event.userIds.length > 0
                                ? notInArray(collabMember.userId, event.userIds)
                                : undefined,
                        ),
                    );
                return { status: 204 };
            });
        }

        case "host": {
            const [room] = await db
                .select({ id: collabRoom.id })
                .from(collabRoom)
                .where(eq(collabRoom.id, event.roomId));
            if (!room) return { status: 404 };
            // Only a member can be handed control (e.g. not someone who was
            // removed a moment ago).
            const [member] = await db
                .select({ userId: collabMember.userId })
                .from(collabMember)
                .where(
                    and(
                        eq(collabMember.roomId, room.id),
                        eq(collabMember.userId, event.userId),
                    ),
                );
            if (!member) return { status: 409 };
            await db
                .update(collabRoom)
                .set({ currentHostId: event.userId, lastActiveAt: now })
                .where(eq(collabRoom.id, room.id));
            return { status: 204 };
        }
    }
}

/**
 * Asks the gateway to disconnect someone from a room (or everyone, without
 * a userId). Best-effort: if the gateway is down, nobody is connected to it
 * anyway, and new connections need a token the website won't give them.
 */
export async function kickFromRoom(
    roomId: string,
    userId: string | undefined,
    reason: KickReason,
): Promise<void> {
    if (!env.LSP_GATEWAY_URL || !env.LSP_GATEWAY_SECRET) return;
    const body = JSON.stringify({ userId, reason });
    const url = `${gatewayHttpUrl(env.LSP_GATEWAY_URL)}/internal/collab/${encodeURIComponent(roomId)}/kick`;
    try {
        const res = await fetch(url, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                [SIGNATURE_HEADER]: signRequest(body, env.LSP_GATEWAY_SECRET),
            },
            body,
            signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) {
            console.error("collab kick failed", { roomId, status: res.status });
        }
    } catch (error) {
        console.error("collab kick failed", { roomId, error: String(error) });
    }
}
