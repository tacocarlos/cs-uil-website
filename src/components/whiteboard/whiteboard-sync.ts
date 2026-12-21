import type * as Y from "yjs";

/** Where a board's elements live in its Yjs document. */
export const WHITEBOARD_KEY = "whiteboard";

/**
 * The parts of an Excalidraw element that syncing relies on. Elements are
 * stored whole (as plain JSON) in a Y.Map keyed by id. Deleted elements
 * stay, marked `isDeleted`, so an offline copy can't bring them back.
 */
export type SyncedElement = {
    id: string;
    type: string;
    version: number;
    versionNonce: number;
    isDeleted?: boolean;
};

/**
 * Element types that aren't allowed: images (not supported yet, and they'd
 * fill the room's saved copy) and embeds (they load other websites).
 */
const BLOCKED_TYPES = new Set(["image", "embeddable", "iframe"]);

export function isAllowed(element: SyncedElement): boolean {
    return !BLOCKED_TYPES.has(element.type);
}

/**
 * Whether `next` should replace `current`. Matches Excalidraw's own
 * reconcileElements: the higher version wins, and between conflicting
 * edits of the same version, the lower versionNonce. So every copy of the
 * map ends up with the same element as every board shows.
 */
export function supersedes(
    next: SyncedElement,
    current: SyncedElement | undefined,
): boolean {
    if (!current) return true;
    if (next.version !== current.version) return next.version > current.version;
    return next.versionNonce < current.versionNonce;
}

/**
 * A copy of an element. Excalidraw edits its elements in place, and a Y.Map
 * keeps the very object it's given, so storing or handing out the same
 * object would let the board change the map without sending an update.
 */
function copy<E>(element: E): E {
    return structuredClone(element);
}

/** Marks map writes made by this board, to tell them apart from teammates'. */
export const LOCAL_ORIGIN = Symbol("whiteboard-local");

/**
 * Keeps a board and a shared Y.Map in step. `push` writes the board's
 * changed elements; `remote` lists the map's elements, for merging into
 * the board when a teammate's change arrives.
 */
export function createWhiteboardSync<E extends SyncedElement>(map: Y.Map<E>) {
    // What was last written or received per element, so pushing an
    // unchanged board (on every pointer move) costs a map lookup each.
    const seen = new Map<string, string>();
    const stamp = (e: SyncedElement) => `${e.version}:${e.versionNonce}`;

    return {
        /** Writes elements that changed on this board. */
        push(elements: readonly E[]) {
            const changed = elements.filter(
                (e) => isAllowed(e) && seen.get(e.id) !== stamp(e),
            );
            if (changed.length === 0) return;
            const write = () => {
                for (const element of changed) {
                    seen.set(element.id, stamp(element));
                    if (supersedes(element, map.get(element.id))) {
                        map.set(element.id, copy(element));
                    }
                }
            };
            if (map.doc) map.doc.transact(write, LOCAL_ORIGIN);
            else write();
        },

        /** Copies of the map's elements (allowed ones), noted as seen. */
        remote(): E[] {
            const elements = [...map.values()].filter(isAllowed).map(copy);
            for (const element of elements) {
                seen.set(element.id, stamp(element));
            }
            return elements;
        },
    };
}
