import { mkdirSync } from "node:fs";
import {
    CLOSE_REMOVED,
    CLOSE_ROOM_GONE,
    CollabRooms,
    type Identity,
    Peer,
} from "./collab";
import { loadConfig } from "./config";
import { checkIsolation, UidPool } from "./isolation";
import { SERVER_IDS } from "./servers";
import { CLOSE_RESTART, log, Session } from "./session";
import { SIGNATURE_HEADER, verifyRequest } from "./signature";
import { type TokenPayload, verifyToken } from "./token";
import { websiteClient } from "./website";

type SocketData =
    | { kind: "lsp"; serverId: string; userId: string; session?: Session }
    | {
          kind: "collab";
          roomId: string;
          identity: Identity;
          maxParticipants: number;
          peer?: Peer;
      };

const config = loadConfig();
checkIsolation(config.sessionUidBase);
if (config.sessionUidBase === undefined) {
    log("sessions not isolated", { reason: "SESSION_UID_BASE is unset" });
}
mkdirSync(config.workspaceRoot, { recursive: true });

const uids = new UidPool(config.sessionUidBase);
const sessions = new Set<Session>();
/** Sessions whose sockets closed but that are still cleaning up. */
const disposing = new Set<Promise<void>>();
// Collaborative rooms need the website for snapshots and membership.
if (config.website.problem) {
    log("collab disabled", { error: config.website.problem });
}
const rooms = config.website.url
    ? new CollabRooms({
          website: websiteClient(config.website.url, config.secret),
          ...config.collab,
      })
    : undefined;

/** How each kick reason closes the connection. */
const KICKS = {
    removed: { code: CLOSE_REMOVED, reason: "removed from the room" },
    left: { code: CLOSE_REMOVED, reason: "left the room" },
    deleted: { code: CLOSE_ROOM_GONE, reason: "room deleted" },
} as const;

function sessionsForUser(userId: string): number {
    let count = 0;
    for (const s of sessions) if (s.userId === userId) count++;
    return count;
}

function reject(status: number, reason: string, fields = {}): Response {
    log("rejected", { status, reason, ...fields });
    return new Response(reason, { status });
}

/** A collab token's room claims, or null if they're missing or malformed. */
function roomClaims(
    payload: TokenPayload,
): { name: string; max: number } | null {
    const { name, max } = payload as TokenPayload & {
        name?: unknown;
        max?: unknown;
    };
    if (typeof name !== "string" || typeof max !== "number") return null;
    if (!Number.isInteger(max) || max < 2 || max > 8) return null;
    return { name: name.slice(0, 100), max };
}

/** POST /internal/collab/:roomId/kick, from the website (signed). */
async function kick(req: Request, roomId: string): Promise<Response> {
    if (!rooms) return new Response("Not found", { status: 404 });
    if (req.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
    }
    const body = await req.text();
    if (
        !verifyRequest(req.headers.get(SIGNATURE_HEADER), body, config.secret)
    ) {
        return reject(401, "bad signature", { roomId });
    }
    let parsed: { userId?: unknown; reason?: unknown };
    try {
        parsed = JSON.parse(body) as typeof parsed;
    } catch {
        return new Response("Bad request", { status: 400 });
    }
    const { userId, reason } = parsed;
    if (
        (userId !== undefined && typeof userId !== "string") ||
        typeof reason !== "string" ||
        !(reason in KICKS)
    ) {
        return new Response("Bad request", { status: 400 });
    }
    const close = KICKS[reason as keyof typeof KICKS];
    const closed = rooms.kick(roomId, userId, close.code, close.reason);
    log("collab kick", { roomId, userId, reason, closed });
    return Response.json({ closed });
}

const server = Bun.serve<SocketData>({
    port: config.port,

    async fetch(req, server) {
        const url = new URL(req.url);
        if (url.pathname === "/health") {
            return Response.json({
                ok: true,
                sessions: sessions.size,
                rooms: rooms?.size ?? 0,
            });
        }

        const kickRoom = /^\/internal\/collab\/([A-Za-z0-9-]+)\/kick$/.exec(
            url.pathname,
        )?.[1];
        if (kickRoom) return kick(req, kickRoom);

        const roomId = /^\/collab\/([A-Za-z0-9-]+)$/.exec(url.pathname)?.[1];
        const serverId = /^\/lsp\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
        const known = roomId
            ? rooms !== undefined
            : serverId !== undefined && SERVER_IDS.includes(serverId);
        if (!known) return new Response("Not found", { status: 404 });

        // Browsers send Origin on WebSocket upgrades but WebSockets aren't
        // subject to CORS, so this check is what stops other sites from
        // using the gateway with a leaked token.
        const origin = req.headers.get("origin") ?? "";
        if (
            config.allowedOrigins.length > 0 &&
            !config.allowedOrigins.includes(origin)
        ) {
            return reject(403, "origin not allowed", { origin });
        }

        // Browsers can't set headers on WebSocket requests, so the token
        // rides in the query string. It expires within a minute.
        const check = verifyToken(
            url.searchParams.get("token") ?? "",
            config.secret,
            roomId ? `collab:${roomId}` : serverId!,
        );
        if (!check.ok) return reject(401, check.reason);
        const userId = check.payload.sub;

        let data: SocketData;
        if (roomId) {
            const claims = roomClaims(check.payload);
            if (!claims) return reject(401, "malformed room claims");
            // Room limits are checked once connected, so the browser gets a
            // close code it can explain (a failed upgrade has no details).
            data = {
                kind: "collab",
                roomId,
                identity: { userId, name: claims.name },
                maxParticipants: claims.max,
            };
        } else {
            if (sessions.size >= config.maxSessions) {
                return reject(503, "gateway at capacity");
            }
            if (sessionsForUser(userId) >= config.maxSessionsPerUser) {
                return reject(429, "too many sessions for user", { userId });
            }
            data = { kind: "lsp", serverId: serverId!, userId };
        }

        if (server.upgrade(req, { data })) return;
        return reject(400, "expected a WebSocket upgrade");
    },

    websocket: {
        // Bun pings idle connections and closes ones that stop answering,
        // which reaps browsers that vanished without a clean close.
        idleTimeout: 120,
        sendPings: true,

        open(ws) {
            const data = ws.data;
            if (data.kind === "collab") {
                const joined = rooms!.join(
                    data.roomId,
                    data.identity,
                    data.maxParticipants,
                    {
                        send: (message) => ws.sendBinary(message),
                        close: (code, reason) => ws.close(code, reason),
                    },
                );
                if (joined instanceof Peer) {
                    data.peer = joined;
                } else {
                    log("collab join refused", {
                        roomId: data.roomId,
                        userId: data.identity.userId,
                        reason: joined.reason,
                    });
                    ws.close(joined.code, joined.reason);
                }
                return;
            }

            try {
                const session = new Session(
                    data.serverId,
                    data.userId,
                    config,
                    {
                        send: (json) => ws.send(json),
                        close: (code, reason) => ws.close(code, reason),
                    },
                    uids,
                );
                data.session = session;
                sessions.add(session);
            } catch (error) {
                log("failed to start session", { error: String(error) });
                ws.close(1011, "failed to start language server");
            }
        },

        message(ws, message) {
            const data = ws.data;
            if (data.kind === "collab") {
                // y-websocket messages are binary.
                if (data.peer && typeof message !== "string") {
                    rooms!.receive(data.peer, message);
                }
                return;
            }
            const text =
                typeof message === "string"
                    ? message
                    : Buffer.from(message).toString("utf8");
            data.session?.fromClient(text);
        },

        close(ws) {
            const data = ws.data;
            if (data.kind === "collab") {
                if (data.peer) rooms!.leave(data.peer);
                return;
            }
            const session = data.session;
            if (!session) return;
            sessions.delete(session);
            const done = session.dispose();
            disposing.add(done);
            void done.finally(() => disposing.delete(done));
        },
    },
});

log("listening", {
    port: server.port,
    servers: SERVER_IDS,
    collab: rooms !== undefined,
    website: config.website.url,
});

async function shutdown() {
    log("shutting down", { sessions: sessions.size, rooms: rooms?.size ?? 0 });
    // Closing a socket removes its session from the set, so snapshot it.
    const ending = [...sessions];
    // Tell editors this is a restart so they reconnect, rather than letting
    // stop() drop the sockets abnormally. Rooms save their snapshots.
    const roomsSaved = rooms?.shutdown(CLOSE_RESTART, "gateway restarting");
    for (const session of ending) {
        session.closeClient(CLOSE_RESTART, "gateway restarting");
    }
    server.stop(true);
    await Promise.all([
        ...ending.map((s) => s.dispose()),
        // Includes sessions whose sockets closed just before shutdown.
        ...disposing,
        roomsSaved,
    ]);
    process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
