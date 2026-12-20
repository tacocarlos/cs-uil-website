/**
 * A minimal y-websocket client for tests: a Y.Doc and an Awareness that
 * talk to the gateway through whatever transport the test provides.
 */
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";

const REMOTE = Symbol("remote");

export type TestClient = ReturnType<typeof createClient>;

export function createClient(send: (data: Uint8Array) => void) {
    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState(null);

    function message(type: number, write: (e: encoding.Encoder) => void) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, type);
        write(encoder);
        return encoding.toUint8Array(encoder);
    }

    doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (origin === REMOTE) return;
        send(message(0, (e) => syncProtocol.writeUpdate(e, update)));
    });
    awareness.on(
        "update",
        (
            { added, updated, removed }: Record<string, number[]>,
            origin: unknown,
        ) => {
            if (origin === REMOTE) return;
            const changed = [...added!, ...updated!, ...removed!];
            send(
                message(1, (e) =>
                    encoding.writeVarUint8Array(
                        e,
                        awarenessProtocol.encodeAwarenessUpdate(
                            awareness,
                            changed,
                        ),
                    ),
                ),
            );
        },
    );

    return {
        doc,
        awareness,
        text: () => doc.getText("code").toString(),
        /** Starts syncing, like y-websocket does on connect. */
        start() {
            send(message(0, (e) => syncProtocol.writeSyncStep1(e, doc)));
        },
        receive(data: Uint8Array) {
            const decoder = decoding.createDecoder(data);
            const type = decoding.readVarUint(decoder);
            if (type === 0) {
                const encoder = encoding.createEncoder();
                encoding.writeVarUint(encoder, 0);
                syncProtocol.readSyncMessage(decoder, encoder, doc, REMOTE);
                if (encoding.length(encoder) > 1) {
                    send(encoding.toUint8Array(encoder));
                }
            } else if (type === 1) {
                awarenessProtocol.applyAwarenessUpdate(
                    awareness,
                    decoding.readVarUint8Array(decoder),
                    REMOTE,
                );
            }
        },
        /** The gateway's announced state: who has host control. */
        gatewayState(): { gateway: true; host: string } | undefined {
            for (const state of awareness.getStates().values()) {
                if (state.gateway)
                    return state as { gateway: true; host: string };
            }
            return undefined;
        },
        destroy() {
            awareness.destroy();
            doc.destroy();
        },
    };
}

export async function waitFor<T>(
    find: () => T | undefined | false,
    ms = 3000,
): Promise<T> {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
        const found = find();
        if (found !== undefined && found !== false) return found;
        await Bun.sleep(5);
    }
    throw new Error("timed out");
}
