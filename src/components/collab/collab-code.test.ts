import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import { createCollabCode, textKey } from "./collab-code";

/** Two browsers' documents, kept in sync like the gateway would. */
function pair() {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin !== "remote") Y.applyUpdate(b, u, "remote");
    });
    b.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin !== "remote") Y.applyUpdate(a, u, "remote");
    });
    return [a, b] as const;
}

/** A collab code whose "editor" records which text it shows. */
function code(doc: Y.Doc) {
    const shown: { text?: Y.Text } = {};
    const collab = createCollabCode(doc, (text) => {
        shown.text = text;
        return () => (shown.text = undefined);
    });
    return { collab, shown, value: () => shown.text?.toJSON() };
}

describe("createCollabCode", () => {
    test("the live host picks the first language and adds its starter", () => {
        const [docA, docB] = pair();
        const host = code(docA);
        const guest = code(docB);

        // Not synced yet, or not the host: nothing is chosen.
        expect(host.collab.initLanguage("62")).toBe(false);
        guest.collab.update({ synced: true, isHost: false });
        expect(guest.collab.initLanguage("71")).toBe(false);

        host.collab.update({ synced: true, isHost: true });
        expect(host.collab.initLanguage("62")).toBe(true);
        expect(guest.collab.languageId()).toBe("62");

        host.collab.attach("62", "class Main {}");
        guest.collab.attach("62", "class Main {}");
        expect(host.value()).toBe("class Main {}");
        expect(guest.value()).toBe("class Main {}");
    });

    test("a guest waits for the host before adding starter code", () => {
        const [docA, docB] = pair();
        const guest = code(docB);
        const host = code(docA);
        host.collab.update({ synced: true, isHost: true });
        host.collab.initLanguage("71");

        guest.collab.update({ synced: true, isHost: false });
        guest.collab.attach("71", "print()");
        expect(guest.value()).toBe("");

        // Handed host control: now they add it, once.
        guest.collab.update({ synced: true, isHost: true });
        host.collab.attach("71", "print()");
        expect(docA.getText(textKey("71")).toJSON()).toBe("print()");
    });

    test("doesn't add starter code again once it's been cleared", () => {
        const [docA] = pair();
        const host = code(docA);
        host.collab.update({ synced: true, isHost: true });
        host.collab.initLanguage("71");
        host.collab.attach("71", "print()");
        docA.getText(textKey("71")).delete(0, 7);

        host.collab.update({ synced: true, isHost: true });
        expect(host.value()).toBe("");
    });

    test("switching language moves everyone, seeding a new language", () => {
        const [docA, docB] = pair();
        const host = code(docA);
        const guest = code(docB);
        host.collab.update({ synced: true, isHost: true });
        guest.collab.update({ synced: true, isHost: false });
        host.collab.initLanguage("71");
        host.collab.attach("71", "print()");
        guest.collab.attach("71", "print()");

        guest.collab.switchLanguage("62", "class Main {}");
        expect(host.collab.languageId()).toBe("62");
        expect(host.value()).toBe("class Main {}");
        expect(guest.value()).toBe("class Main {}");

        // Back to Python: its code is still there.
        host.collab.switchLanguage("71", "print()");
        expect(guest.value()).toBe("print()");
    });

    test("an offline switch doesn't seed (it can't know the room's state)", () => {
        const doc = new Y.Doc();
        const offline = code(doc);
        offline.collab.attach("71", "print()");
        offline.collab.switchLanguage("62", "class Main {}");
        expect(offline.value()).toBe("");
    });

    test("reset replaces the current language's code for everyone", () => {
        const [docA, docB] = pair();
        const host = code(docA);
        const guest = code(docB);
        host.collab.update({ synced: true, isHost: true });
        host.collab.initLanguage("71");
        host.collab.attach("71", "print()");
        guest.collab.attach("71", "print()");
        docB.getText(textKey("71")).insert(7, "\nx = 1");

        host.collab.reset("print()");
        expect(guest.value()).toBe("print()");
    });

    test("destroy stops showing the room's code", () => {
        const doc = new Y.Doc();
        const c = code(doc);
        c.collab.attach("71", "");
        c.collab.destroy();
        expect(c.shown.text).toBeUndefined();
    });
});
