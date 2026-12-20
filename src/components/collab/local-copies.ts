/**
 * Each room this browser opens keeps a copy in IndexedDB (y-indexeddb).
 * This remembers when each was last opened, so copies of rooms not opened
 * in 30 days, or that the user is no longer in, can be deleted.
 */

const STORAGE_KEY = "collab-rooms-opened";
export const LOCAL_COPY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The IndexedDB database holding a room's copy. */
export function localCopyName(roomId: string) {
    return `collab-room-${roomId}`;
}

type Opened = Record<string, number>;

function read(): Opened {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(STORAGE_KEY) ?? "{}",
        );
        return parsed && typeof parsed === "object" ? (parsed as Opened) : {};
    } catch {
        return {};
    }
}

function write(opened: Opened) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(opened));
    } catch {
        // Storage full or blocked: cleanup just waits.
    }
}

export function rememberOpened(roomId: string, now = Date.now()) {
    write({ ...read(), [roomId]: now });
}

/**
 * Rooms whose copies should go: not opened in 30 days, or (when the
 * user's rooms are known) not one of them any more.
 */
export function staleCopies(
    opened: Opened,
    myRoomIds: Set<string> | null,
    now = Date.now(),
): string[] {
    return Object.entries(opened)
        .filter(
            ([id, at]) =>
                now - at > LOCAL_COPY_DAYS * DAY_MS ||
                (myRoomIds !== null && !myRoomIds.has(id)),
        )
        .map(([id]) => id);
}

/** Deletes these rooms' copies from this browser. */
export function forgetCopies(roomIds: string[]) {
    if (roomIds.length === 0) return;
    const opened = read();
    for (const id of roomIds) {
        indexedDB.deleteDatabase(localCopyName(id));
        delete opened[id];
    }
    write(opened);
}

/** Deletes copies of rooms not opened lately, or the user has left. */
export function cleanUpLocalCopies(myRoomIds: Set<string> | null) {
    forgetCopies(staleCopies(read(), myRoomIds));
}
