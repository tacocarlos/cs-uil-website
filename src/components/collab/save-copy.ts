import * as Y from "yjs";
import {
    WHITEBOARD_KEY,
    type SyncedElement,
} from "~/components/whiteboard/whiteboard-sync";
import {
    writePersisted,
    writeStorage,
} from "~/components/problem-workspace/use-persisted-state";
import { textKey } from "./collab-code";
import type { RoomCarry } from "./room-carry";

/**
 * Saving a copy of a room's work (its current language's code and its
 * whiteboard) to the student's own editor: the problem's practice page,
 * or the sandbox for a sandbox room. The reverse of starting a room from
 * your work (room-carry.ts), with the same shape.
 */
export type RoomCopy = RoomCarry;

/** The room's work as it is now, or null before it has a language. */
export function snapshotRoom(doc: Y.Doc): RoomCopy | null {
    const languageId = doc.getMap<unknown>("meta").get("language");
    if (typeof languageId !== "string") return null;
    return {
        languageId,
        code: doc.getText(textKey(languageId)).toJSON(),
        board: [...doc.getMap<SyncedElement>(WHITEBOARD_KEY).values()]
            .filter((e) => !e.isDeleted)
            .map((e) => structuredClone(e)),
    };
}

/** Where a room's copy goes, and how to describe and open it. */
export function copyTarget(problem: { id: number; name: string } | null) {
    return problem
        ? {
              storagePrefix: `problem-${problem.id}`,
              label: `your editor for ${problem.name}`,
              href: `/resources/past-problem/${problem.id}`,
          }
        : { storagePrefix: "sandbox", label: "the sandbox", href: "/sandbox" };
}

/**
 * Puts the code in the editor saved under `storagePrefix` (see
 * local-document.ts), replacing what's there for that language, and
 * selects the language.
 */
export function saveCodeCopy(storagePrefix: string, copy: RoomCopy) {
    writeStorage(`${storagePrefix}-code-${copy.languageId}`, copy.code);
    writePersisted(`${storagePrefix}-language`, copy.languageId);
}

/** Replaces the elements in a board's map with `board`. */
export function replaceBoard(
    map: Y.Map<SyncedElement>,
    board: SyncedElement[],
) {
    const run = () => {
        for (const id of [...map.keys()]) map.delete(id);
        for (const element of board) {
            map.set(element.id, structuredClone(element));
        }
    };
    if (map.doc) map.doc.transact(run);
    else run();
}

/** Replaces the local whiteboard called `name` (see LocalWhiteboard). */
export async function saveBoardCopy(name: string, board: SyncedElement[]) {
    const { IndexeddbPersistence } = await import("y-indexeddb");
    const doc = new Y.Doc();
    const persistence = new IndexeddbPersistence(`whiteboard-${name}`, doc);
    try {
        await persistence.whenSynced;
        replaceBoard(doc.getMap<SyncedElement>(WHITEBOARD_KEY), board);
    } finally {
        await persistence.destroy();
        doc.destroy();
    }
}
