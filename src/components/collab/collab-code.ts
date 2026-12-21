import type * as Y from "yjs";

/**
 * A collaborative room's code, in a Yjs document shared with teammates:
 *
 * - `code:<languageId>`: one text per language, so switching languages
 *   keeps everyone's work
 * - `meta`: `language` (the room's selected language) and `seeded:<id>`
 *   (that language's starter code has been added once)
 *
 * Starter code has one writer, so it's never added twice: the live host
 * when the room is new, or whoever switches to a language nobody has used.
 * Both wait until this copy has synced with the gateway, since an unsynced
 * copy can't tell a new room from one it hasn't heard about yet.
 *
 * The editor binding is passed in (`bind`), so this works without Monaco.
 */
export const textKey = (languageId: string) => `code:${languageId}`;
export const seededKey = (languageId: string) => `seeded:${languageId}`;

export type CollabCodeState = {
    /** Synced with the gateway at least once since opening. */
    synced: boolean;
    /** This user has host control right now. */
    isHost: boolean;
};

export function createCollabCode(
    doc: Y.Doc,
    /** Shows `text` in the editor; returns a function that stops it. */
    bind: (text: Y.Text) => () => void,
) {
    const meta = doc.getMap<unknown>("meta");
    const starters = new Map<string, string>();
    let state: CollabCodeState = { synced: false, isHost: false };
    let boundId: string | undefined;
    let unbind: (() => void) | undefined;

    const selected = () => {
        const id = meta.get("language");
        return typeof id === "string" ? id : undefined;
    };

    function seed(languageId: string) {
        const starter = starters.get(languageId);
        if (starter === undefined || meta.get(seededKey(languageId))) return;
        doc.transact(() => {
            const text = doc.getText(textKey(languageId));
            if (text.length === 0) text.insert(0, starter);
            meta.set(seededKey(languageId), true);
        });
    }

    function bindTo(languageId: string) {
        if (boundId === languageId) return;
        unbind?.();
        boundId = languageId;
        unbind = bind(doc.getText(textKey(languageId)));
    }

    /** The live host adds the starter for a language nobody has seeded. */
    function hostSeed() {
        if (state.synced && state.isHost && boundId !== undefined) {
            seed(boundId);
        }
    }

    // Someone (maybe this user) changed the room's language.
    const onMeta = (event: Y.YMapEvent<unknown>) => {
        if (!event.keysChanged.has("language") || boundId === undefined) return;
        const id = selected();
        if (id !== undefined) bindTo(id);
    };
    meta.observe(onMeta);

    return {
        /** The room's language, once someone has picked one. */
        languageId: selected,

        /** Called when sync or host control changes. */
        update(next: CollabCodeState) {
            state = next;
            hostSeed();
        },

        /**
         * A new room: the live host picks its first language. Returns
         * whether the room now has one.
         */
        initLanguage(languageId: string): boolean {
            if (selected() === undefined && state.synced && state.isHost) {
                meta.set("language", languageId);
            }
            return selected() !== undefined;
        },

        /** Starts showing the room's code in a newly mounted editor. */
        attach(languageId: string, starterCode: string) {
            starters.set(languageId, starterCode);
            bindTo(languageId);
            hostSeed();
        },

        /** Switches the room's language, adding its starter if it's new. */
        switchLanguage(languageId: string, starterCode: string) {
            starters.set(languageId, starterCode);
            doc.transact(() => {
                if (state.synced) seed(languageId);
                meta.set("language", languageId);
            });
        },

        /** Replaces the current language's code with its starter. */
        reset(starterCode: string) {
            if (boundId === undefined) return;
            const text = doc.getText(textKey(boundId));
            doc.transact(() => {
                text.delete(0, text.length);
                text.insert(0, starterCode);
            });
        },

        destroy() {
            meta.unobserve(onMeta);
            unbind?.();
            unbind = undefined;
        },
    };
}

export type CollabCode = ReturnType<typeof createCollabCode>;
