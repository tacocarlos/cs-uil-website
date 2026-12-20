import { SIGNATURE_HEADER, signRequest } from "./signature";

/**
 * Calls from the gateway to the website about collaborative rooms, all to
 * one signed endpoint (`POST /api/collab/events` on the website). The
 * website owns the database; the gateway owns what's live.
 */
export type RoomInfo = {
    /** The latest snapshot of the shared document (Yjs update), if any. */
    state: Uint8Array | null;
    /** The room's creator. */
    hostId: string;
    /** Who has host control now. */
    currentHostId: string;
};

export type CollabEvent =
    | { type: "load"; roomId: string }
    | { type: "snapshot"; roomId: string; state: string }
    | { type: "presence"; roomId: string; userIds: string[] }
    | { type: "host"; roomId: string; userId: string };

export interface Website {
    /** The room's saved state, or null if it no longer exists. */
    load(roomId: string): Promise<RoomInfo | null>;
    /** These resolve to false if the room no longer exists (deleted). */
    snapshot(roomId: string, state: Uint8Array): Promise<boolean>;
    presence(roomId: string, userIds: string[]): Promise<boolean>;
    host(roomId: string, userId: string): Promise<boolean>;
}

const TIMEOUT_MS = 10_000;

export class WebsiteError extends Error {}

export function websiteClient(
    baseUrl: string,
    secret: string,
    fetchImpl: typeof fetch = fetch,
): Website {
    const url = `${baseUrl.replace(/\/+$/, "")}/api/collab/events`;

    async function send(event: CollabEvent): Promise<Response> {
        const body = JSON.stringify(event);
        let res: Response;
        try {
            res = await fetchImpl(url, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    [SIGNATURE_HEADER]: signRequest(body, secret),
                },
                body,
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
        } catch (error) {
            throw new WebsiteError(`${event.type}: ${String(error)}`);
        }
        if (!res.ok && res.status !== 404) {
            throw new WebsiteError(`${event.type}: HTTP ${res.status}`);
        }
        return res;
    }

    return {
        async load(roomId) {
            const res = await send({ type: "load", roomId });
            if (res.status === 404) return null;
            const info = (await res.json()) as {
                state: string | null;
                hostId: string;
                currentHostId: string;
            };
            return {
                state: info.state ? Buffer.from(info.state, "base64") : null,
                hostId: info.hostId,
                currentHostId: info.currentHostId,
            };
        },
        async snapshot(roomId, state) {
            const res = await send({
                type: "snapshot",
                roomId,
                state: Buffer.from(state).toString("base64"),
            });
            return res.status !== 404;
        },
        async presence(roomId, userIds) {
            const res = await send({ type: "presence", roomId, userIds });
            return res.status !== 404;
        },
        async host(roomId, userId) {
            const res = await send({ type: "host", roomId, userId });
            return res.status !== 404;
        },
    };
}
