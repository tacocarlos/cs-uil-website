/**
 * Collaborative rooms: one shared Yjs document per room, kept in memory
 * while anyone is connected. Speaks y-websocket's protocol, so browsers use
 * its stock WebsocketProvider. The website stores snapshots and membership;
 * browsers keep their own copies (IndexedDB) and re-sync on reconnect, so a
 * gateway restart loses nothing.
 */
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { log } from "./session";
import type { Website } from "./website";

// y-websocket message types. (2, auth, is unused.)
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;

/** WebSocket close codes the room page tells apart. */
export const CLOSE_REMOVED = 4003;
export const CLOSE_ROOM_GONE = 4004;
export const CLOSE_ROOM_FULL = 4005;
export const CLOSE_TOO_MANY_CONNECTIONS = 4006;
/** Standard "Try Again Later": the client should reconnect with backoff. */
export const CLOSE_TRY_AGAIN = 1013;
const CLOSE_BAD_DATA = 1007;

/** Applying the saved snapshot isn't an edit. */
const LOAD_ORIGIN = Symbol("load");
const SNAPSHOT_RETRY_DELAYS_MS = [1_000, 3_000];

export type Identity = {
    userId: string;
    /** Shown next to this user's cursor. */
    name: string;
};

export type Connection = {
    send(data: Uint8Array): void;
    close(code: number, reason: string): void;
};

export type Timings = {
    /** Save a snapshot this long after the last edit... */
    snapshotDelayMs: number;
    /** ...but at least this often while edits keep coming. */
    snapshotMaxDelayMs: number;
    /** How long the host may be gone before someone else takes over. */
    hostGraceMs: number;
};

export type Limits = {
    maxRooms: number;
    maxConnectionsPerUser: number;
};

type RoomDeps = {
    website: Website;
    timings: Timings;
    onEmpty: (room: Room) => void;
    random: () => number;
};

/** One browser tab in a room. */
export class Peer {
    /** Awareness client IDs this connection announced. */
    readonly clients = new Set<number>();

    constructor(
        readonly room: Room,
        readonly identity: Identity,
        readonly connection: Connection,
    ) {}
}

function awarenessMessage(
    awareness: awarenessProtocol.Awareness,
    clients: number[],
): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, clients),
    );
    return encoding.toUint8Array(encoder);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * A room's live document and the connections editing it.
 *
 * Who has host control is announced in the gateway's own awareness state
 * (`{ gateway: true, host }`) rather than the document, so stale offline
 * copies can't bring back an old host when they sync.
 */
export class Room {
    readonly doc = new Y.Doc();
    readonly awareness = new awarenessProtocol.Awareness(this.doc);
    readonly peers = new Set<Peer>();

    private ready = false;
    private failed = false;
    private destroyed = false;
    private hostId = "";
    private currentHostId = "";
    /** Which user each awareness client ID belongs to. */
    private readonly owners = new Map<number, Identity>();
    private dirtySince: number | undefined;
    private snapshotTimer: ReturnType<typeof setTimeout> | undefined;
    private hostTimer: ReturnType<typeof setTimeout> | undefined;
    private lastPresence: string | undefined;
    /** Messages that arrived before the room loaded, in order. */
    private pending: [Peer, Uint8Array][] = [];
    /** Website calls, in order. */
    private outbox: Promise<void> = Promise.resolve();

    constructor(
        readonly id: string,
        private readonly deps: RoomDeps,
    ) {
        // Not announced until the room is loaded and has a host.
        this.awareness.setLocalState(null);
        this.doc.on("update", this.onDocUpdate);
        this.awareness.on("update", this.onAwarenessUpdate);
        void this.load();
    }

    get host(): string {
        return this.currentHostId;
    }

    /** Couldn't load: new connections need a fresh room. */
    get unusable(): boolean {
        return this.failed || this.destroyed;
    }

    connectedUsers(): Set<string> {
        return new Set([...this.peers].map((p) => p.identity.userId));
    }

    add(peer: Peer): void {
        this.peers.add(peer);
        if (this.ready) {
            this.greet(peer);
            this.peersChanged();
        }
    }

    remove(peer: Peer): void {
        if (!this.peers.delete(peer)) return;
        if (peer.clients.size > 0) {
            const clients = [...peer.clients];
            for (const client of clients) this.owners.delete(client);
            awarenessProtocol.removeAwarenessStates(
                this.awareness,
                clients,
                null,
            );
        }
        if (this.ready) this.peersChanged();
        if (this.peers.size === 0) this.deps.onEmpty(this);
    }

    /** Handles a message now, or once the room has loaded. */
    receive(peer: Peer, data: Uint8Array): void {
        if (this.unusable || !this.peers.has(peer)) return;
        if (this.ready) this.handle(peer, data);
        else this.pending.push([peer, data]);
    }

    /** Saves a snapshot now if there are unsaved edits. Resolves when done. */
    flush(): Promise<void> {
        clearTimeout(this.snapshotTimer);
        this.snapshotTimer = undefined;
        if (!this.ready || this.dirtySince === undefined) return this.outbox;
        this.dirtySince = undefined;
        const state = Y.encodeStateAsUpdate(this.doc);
        return this.enqueue("snapshot", async () => {
            for (let attempt = 0; ; attempt++) {
                try {
                    return await this.deps.website.snapshot(this.id, state);
                } catch (error) {
                    const delay = SNAPSHOT_RETRY_DELAYS_MS[attempt];
                    if (delay === undefined) {
                        // Try again after the next edit; browsers still
                        // have their copies either way.
                        if (!this.destroyed) this.markDirty();
                        throw error;
                    }
                    await Bun.sleep(delay);
                }
            }
        });
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        clearTimeout(this.snapshotTimer);
        clearTimeout(this.hostTimer);
        this.awareness.destroy();
        this.doc.destroy();
    }

    private async load(): Promise<void> {
        let info: Awaited<ReturnType<Website["load"]>>;
        try {
            info = await this.deps.website.load(this.id);
        } catch (error) {
            log("collab load failed", { room: this.id, error: String(error) });
            this.closeAll(CLOSE_TRY_AGAIN, "couldn't load the room");
            return;
        }
        if (this.destroyed) return;
        if (!info) {
            this.closeAll(CLOSE_ROOM_GONE, "room not found");
            return;
        }

        if (info.state) Y.applyUpdate(this.doc, info.state, LOAD_ORIGIN);
        this.hostId = info.hostId;
        this.currentHostId = info.currentHostId;
        this.awareness.setLocalState({
            gateway: true,
            host: this.currentHostId,
        });
        this.ready = true;
        for (const [peer, data] of this.pending.splice(0)) {
            if (this.peers.has(peer)) this.handle(peer, data);
        }
        for (const peer of this.peers) this.greet(peer);
        this.peersChanged();
    }

    /** Starts a new connection's sync, and shows it who's here. */
    private greet(peer: Peer): void {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeSyncStep1(encoder, this.doc);
        peer.connection.send(encoding.toUint8Array(encoder));
        peer.connection.send(
            awarenessMessage(this.awareness, [
                ...this.awareness.getStates().keys(),
            ]),
        );
    }

    private handle(peer: Peer, data: Uint8Array): void {
        try {
            const decoder = decoding.createDecoder(data);
            const type = decoding.readVarUint(decoder);
            if (type === MESSAGE_SYNC) {
                const encoder = encoding.createEncoder();
                encoding.writeVarUint(encoder, MESSAGE_SYNC);
                syncProtocol.readSyncMessage(decoder, encoder, this.doc, peer);
                // Only a reply to sync step 1 writes anything.
                if (encoding.length(encoder) > 1) {
                    peer.connection.send(encoding.toUint8Array(encoder));
                }
            } else if (type === MESSAGE_AWARENESS) {
                awarenessProtocol.applyAwarenessUpdate(
                    this.awareness,
                    decoding.readVarUint8Array(decoder),
                    peer,
                );
            } else if (type === MESSAGE_QUERY_AWARENESS) {
                peer.connection.send(
                    awarenessMessage(this.awareness, [
                        ...this.awareness.getStates().keys(),
                    ]),
                );
            }
        } catch (error) {
            log("bad collab message", {
                room: this.id,
                userId: peer.identity.userId,
                error: String(error),
            });
            this.remove(peer);
            peer.connection.close(CLOSE_BAD_DATA, "bad message");
        }
    }

    private onDocUpdate = (update: Uint8Array, origin: unknown): void => {
        if (origin === LOAD_ORIGIN) return;
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        const message = encoding.toUint8Array(encoder);
        for (const peer of this.peers) {
            if (peer !== origin) peer.connection.send(message);
        }
        this.markDirty();
    };

    private onAwarenessUpdate = (
        {
            added,
            updated,
            removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
    ): void => {
        if (origin instanceof Peer) {
            for (const client of added) {
                if (this.owners.has(client)) continue;
                this.owners.set(client, origin.identity);
                origin.clients.add(client);
            }
            for (const client of removed) {
                if (origin.clients.delete(client)) this.owners.delete(client);
            }
            // Names come from the signed token, not from the browser, so
            // nobody can label their cursor as someone else.
            const states = this.awareness.getStates();
            for (const client of [...added, ...updated]) {
                const owner = this.owners.get(client);
                const state = states.get(client);
                if (!owner || !state) continue;
                state.user = {
                    ...(isRecord(state.user) ? state.user : {}),
                    id: owner.userId,
                    name: owner.name,
                };
            }
        }
        const message = awarenessMessage(this.awareness, [
            ...added,
            ...updated,
            ...removed,
        ]);
        for (const peer of this.peers) peer.connection.send(message);
    };

    private markDirty(): void {
        const now = Date.now();
        this.dirtySince ??= now;
        const { snapshotDelayMs, snapshotMaxDelayMs } = this.deps.timings;
        const delay = Math.max(
            0,
            Math.min(
                snapshotDelayMs,
                this.dirtySince + snapshotMaxDelayMs - now,
            ),
        );
        clearTimeout(this.snapshotTimer);
        this.snapshotTimer = setTimeout(() => void this.flush(), delay);
    }

    /** Reports who's connected, and hands host control over if needed. */
    private peersChanged(): void {
        const users = this.connectedUsers();
        const sorted = [...users].sort();
        const key = sorted.join(",");
        if (key !== this.lastPresence) {
            this.lastPresence = key;
            void this.enqueue("presence", () =>
                this.deps.website.presence(this.id, sorted),
            );
        }
        this.reconcileHost(users);
    }

    private reconcileHost(connected: Set<string>): void {
        // The room's creator gets control back as soon as they're here.
        if (connected.has(this.hostId)) {
            this.clearHostTimer();
            if (this.currentHostId !== this.hostId) this.setHost(this.hostId);
            return;
        }
        // The host is here, or nobody is: nothing to hand over.
        if (connected.has(this.currentHostId) || connected.size === 0) {
            this.clearHostTimer();
            return;
        }
        // Wait out a reload or Wi-Fi blip before handing control over.
        this.hostTimer ??= setTimeout(
            () => this.hostGraceOver(),
            this.deps.timings.hostGraceMs,
        );
    }

    private hostGraceOver(): void {
        this.hostTimer = undefined;
        if (this.destroyed) return;
        const connected = [...this.connectedUsers()];
        if (connected.length === 0 || connected.includes(this.currentHostId))
            return;
        const next =
            connected[Math.floor(this.deps.random() * connected.length)]!;
        this.setHost(next);
    }

    private clearHostTimer(): void {
        clearTimeout(this.hostTimer);
        this.hostTimer = undefined;
    }

    private setHost(userId: string): void {
        this.currentHostId = userId;
        this.awareness.setLocalStateField("host", userId);
        void this.enqueue("host", () =>
            this.deps.website.host(this.id, userId),
        );
        log("collab host changed", { room: this.id, host: userId });
    }

    private gone(): void {
        if (this.failed || this.destroyed) return;
        log("collab room deleted while open", { room: this.id });
        // Nothing left to save it to.
        clearTimeout(this.snapshotTimer);
        this.snapshotTimer = undefined;
        this.dirtySince = undefined;
        this.closeAll(CLOSE_ROOM_GONE, "room deleted");
    }

    private closeAll(code: number, reason: string): void {
        this.failed = true;
        this.pending = [];
        for (const peer of [...this.peers]) peer.connection.close(code, reason);
    }

    /**
     * Queues a report to the website. A report answered "no such room"
     * means the room was deleted (e.g. as inactive) with people still here:
     * close it for them, as a delete's kick would have.
     */
    private enqueue(
        label: string,
        call: () => Promise<boolean>,
    ): Promise<void> {
        this.outbox = this.outbox
            .then(async () => {
                if ((await call()) === false) this.gone();
            })
            .catch((error: unknown) => {
                log("collab callback failed", {
                    room: this.id,
                    call: label,
                    error: String(error),
                });
            });
        return this.outbox;
    }
}

/** Every live room on this gateway. */
export class CollabRooms {
    private readonly rooms = new Map<string, Room>();

    constructor(
        private readonly deps: {
            website: Website;
            timings: Timings;
            limits: Limits;
            random?: () => number;
        },
    ) {}

    get size(): number {
        return this.rooms.size;
    }

    get(roomId: string): Room | undefined {
        return this.rooms.get(roomId);
    }

    /** Adds a connection to a room, or says why it can't join. */
    join(
        roomId: string,
        identity: Identity,
        maxParticipants: number,
        connection: Connection,
    ): Peer | { code: number; reason: string } {
        if (
            this.connectionsFor(identity.userId) >=
            this.deps.limits.maxConnectionsPerUser
        ) {
            return {
                code: CLOSE_TOO_MANY_CONNECTIONS,
                reason: "too many open rooms",
            };
        }

        let room = this.rooms.get(roomId);
        if (room?.unusable) room = undefined;
        if (room) {
            const users = room.connectedUsers();
            if (!users.has(identity.userId) && users.size >= maxParticipants) {
                return { code: CLOSE_ROOM_FULL, reason: "room is full" };
            }
        } else {
            if (this.rooms.size >= this.deps.limits.maxRooms) {
                return { code: CLOSE_TRY_AGAIN, reason: "gateway at capacity" };
            }
            room = new Room(roomId, {
                website: this.deps.website,
                timings: this.deps.timings,
                random: this.deps.random ?? Math.random,
                onEmpty: (r) => void this.emptied(r),
            });
            this.rooms.set(roomId, room);
        }

        const peer = new Peer(room, identity, connection);
        room.add(peer);
        return peer;
    }

    leave(peer: Peer): void {
        peer.room.remove(peer);
    }

    receive(peer: Peer, data: Uint8Array): void {
        peer.room.receive(peer, data);
    }

    /**
     * Disconnects one user from a room (removed, or left), or everyone (the
     * room was deleted). Returns how many connections were closed.
     */
    kick(
        roomId: string,
        userId: string | undefined,
        code: number,
        reason: string,
    ): number {
        const room = this.rooms.get(roomId);
        if (!room) return 0;
        let closed = 0;
        for (const peer of [...room.peers]) {
            if (userId !== undefined && peer.identity.userId !== userId)
                continue;
            // Stop handling their messages now, not when the close lands.
            room.remove(peer);
            peer.connection.close(code, reason);
            closed++;
        }
        return closed;
    }

    /** Closes every connection and saves every room. */
    async shutdown(code: number, reason: string): Promise<void> {
        const rooms = [...this.rooms.values()];
        this.rooms.clear();
        await Promise.all(
            rooms.map(async (room) => {
                for (const peer of [...room.peers]) {
                    peer.connection.close(code, reason);
                }
                await room.flush();
                room.destroy();
            }),
        );
    }

    private connectionsFor(userId: string): number {
        let count = 0;
        for (const room of this.rooms.values()) {
            for (const peer of room.peers) {
                if (peer.identity.userId === userId) count++;
            }
        }
        return count;
    }

    private async emptied(room: Room): Promise<void> {
        await room.flush();
        // Someone may have joined while the snapshot was saving.
        if (room.peers.size > 0) return;
        // (A room that failed to load may already have been replaced.)
        if (this.rooms.get(room.id) === room) this.rooms.delete(room.id);
        room.destroy();
    }
}
