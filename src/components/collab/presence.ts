/**
 * Who's in a room and where their cursors are, from the room's awareness
 * states. The gateway rewrites each state's `user.id` and `user.name` from
 * the signed connection token, so those can be trusted; colours are derived
 * from the id here rather than taken from the browser.
 */

/** Distinct on light and dark editor themes. */
const COLORS = [
    "#e6194b",
    "#3cb44b",
    "#4363d8",
    "#f58231",
    "#911eb4",
    "#0aa5a5",
    "#d6338c",
    "#9a6324",
];

export function colorFor(userId: string): string {
    let hash = 0;
    for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) | 0;
    return COLORS[Math.abs(hash) % COLORS.length]!;
}

export type Peer = { userId: string; name: string; color: string };

type State = Record<string, unknown>;

function userOf(state: State): { id: string; name: string } | undefined {
    const user = state.user as { id?: unknown; name?: unknown } | undefined;
    if (typeof user?.id !== "string" || typeof user.name !== "string") return;
    return { id: user.id, name: user.name };
}

/** The gateway's own state: who has host control. */
export function hostFrom(states: Map<number, State>): string | undefined {
    for (const state of states.values()) {
        if (state.gateway === true && typeof state.host === "string") {
            return state.host;
        }
    }
    return undefined;
}

/** Everyone connected, once each (a user may have several tabs open). */
export function peersFrom(states: Map<number, State>): Peer[] {
    const peers = new Map<string, Peer>();
    for (const state of states.values()) {
        const user = userOf(state);
        if (!user || peers.has(user.id)) continue;
        peers.set(user.id, {
            userId: user.id,
            name: user.name,
            color: colorFor(user.id),
        });
    }
    return [...peers.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A CSS string literal; names are user-chosen, so escape everything risky. */
function cssString(value: string): string {
    return `"${value.replace(/[\\"\n\r\f<>]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
}

/**
 * Styles for y-monaco's remote cursor decorations
 * (`yRemoteSelection-<clientId>`, `yRemoteSelectionHead-<clientId>`): each
 * teammate's selection in their colour, with their name over the caret.
 */
export function cursorStyles(
    states: Map<number, State>,
    ownClientId: number,
): string {
    const rules: string[] = [];
    for (const [clientId, state] of states) {
        const user = userOf(state);
        if (clientId === ownClientId || !user) continue;
        const color = colorFor(user.id);
        rules.push(
            `.yRemoteSelection-${clientId} { background-color: ${color}40; }`,
            `.yRemoteSelectionHead-${clientId} { position: absolute; height: 100%; box-sizing: border-box; border-left: 2px solid ${color}; }`,
            `.yRemoteSelectionHead-${clientId}::after { content: ${cssString(user.name)}; position: absolute; top: -1.4em; left: -2px; padding: 0 4px; border-radius: 3px 3px 3px 0; background: ${color}; color: white; font-size: 11px; line-height: 1.4em; white-space: nowrap; pointer-events: none; z-index: 10; }`,
        );
    }
    return rules.join("\n");
}

/** Where someone's pointer is on the whiteboard (in board coordinates). */
export type BoardPointer = { x: number; y: number };

/**
 * Teammates' whiteboard pointers, keyed by connection (a user's tabs each
 * get one), skipping this tab and anyone not on the whiteboard.
 */
export function boardPointersFrom(
    states: Map<number, State>,
    ownClientId: number,
): Map<string, { name: string; color: string; pointer: BoardPointer }> {
    const pointers = new Map<
        string,
        { name: string; color: string; pointer: BoardPointer }
    >();
    for (const [clientId, state] of states) {
        if (clientId === ownClientId) continue;
        const user = userOf(state);
        const pointer = state.boardPointer as Partial<BoardPointer> | null;
        if (
            !user ||
            typeof pointer?.x !== "number" ||
            typeof pointer.y !== "number" ||
            !Number.isFinite(pointer.x) ||
            !Number.isFinite(pointer.y)
        ) {
            continue;
        }
        pointers.set(String(clientId), {
            name: user.name,
            color: colorFor(user.id),
            pointer: { x: pointer.x, y: pointer.y },
        });
    }
    return pointers;
}
