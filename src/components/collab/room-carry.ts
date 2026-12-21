import * as Y from "yjs";
import {
    isAllowed,
    WHITEBOARD_KEY,
    type SyncedElement,
} from "~/components/whiteboard/whiteboard-sync";
import { seededKey, textKey } from "./collab-code";

/**
 * What a student was working on when they started a room (their code, its
 * language, and their whiteboard), so the room starts from it instead of
 * the starter code and an empty board.
 *
 * It's kept in sessionStorage between starting the room and its page
 * opening, then written into the room's document by the creator's browser:
 * once, when it's first synced with host control, and only if the room is
 * still new.
 */
export type RoomCarry = {
    languageId: string;
    code: string;
    board: SyncedElement[];
};

const storageKey = (roomId: string) => `room-carry-${roomId}`;

export function saveCarry(roomId: string, carry: RoomCarry) {
    try {
        sessionStorage.setItem(storageKey(roomId), JSON.stringify(carry));
    } catch {
        // Storage full or blocked: the room starts fresh instead.
    }
}

export function loadCarry(roomId: string): RoomCarry | undefined {
    try {
        const raw = sessionStorage.getItem(storageKey(roomId));
        if (!raw) return undefined;
        const value = JSON.parse(raw) as Partial<RoomCarry>;
        if (
            typeof value.languageId !== "string" ||
            typeof value.code !== "string" ||
            !Array.isArray(value.board)
        ) {
            return undefined;
        }
        return value as RoomCarry;
    } catch {
        return undefined;
    }
}

export function clearCarry(roomId: string) {
    try {
        sessionStorage.removeItem(storageKey(roomId));
    } catch {
        // Nothing to clear.
    }
}

/**
 * Writes `carry` into a new room's document: its language, its code (in
 * place of the starter), and the board. Does nothing (returns false) once
 * the room has a language, i.e. it isn't new.
 */
export function seedRoom(doc: Y.Doc, carry: RoomCarry): boolean {
    const meta = doc.getMap<unknown>("meta");
    if (meta.get("language") !== undefined) return false;
    doc.transact(() => {
        meta.set("language", carry.languageId);
        // Empty code gets the starter, as usual.
        if (carry.code.trim()) {
            const text = doc.getText(textKey(carry.languageId));
            if (text.length === 0) text.insert(0, carry.code);
            meta.set(seededKey(carry.languageId), true);
        }
        const board = doc.getMap<SyncedElement>(WHITEBOARD_KEY);
        if (board.size === 0) {
            for (const element of carry.board) {
                if (isAllowed(element) && !element.isDeleted) {
                    board.set(element.id, structuredClone(element));
                }
            }
        }
    });
    return true;
}

/** The elements on a whiteboard kept in this browser (see LocalWhiteboard). */
export async function readLocalBoard(name: string): Promise<SyncedElement[]> {
    const { IndexeddbPersistence } = await import("y-indexeddb");
    const doc = new Y.Doc();
    const persistence = new IndexeddbPersistence(`whiteboard-${name}`, doc);
    try {
        await persistence.whenSynced;
        return [...doc.getMap<SyncedElement>(WHITEBOARD_KEY).values()]
            .filter((e) => !e.isDeleted)
            .map((e) => structuredClone(e));
    } finally {
        await persistence.destroy();
        doc.destroy();
    }
}
