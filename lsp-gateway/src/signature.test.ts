import { describe, expect, test } from "bun:test";
import { signRequest, verifyRequest } from "./signature";
import { websiteClient } from "./website";

const SECRET = "s".repeat(32);
const NOW = 1_800_000_000_000;

describe("request signatures", () => {
    test("verify for the same body and secret", () => {
        const header = signRequest('{"a":1}', SECRET, NOW);
        expect(verifyRequest(header, '{"a":1}', SECRET, NOW)).toBe(true);
    });

    test("reject a different body, secret, or a stale timestamp", () => {
        const header = signRequest('{"a":1}', SECRET, NOW);
        expect(verifyRequest(header, '{"a":2}', SECRET, NOW)).toBe(false);
        expect(verifyRequest(header, '{"a":1}', "t".repeat(32), NOW)).toBe(
            false,
        );
        expect(verifyRequest(header, '{"a":1}', SECRET, NOW + 61_000)).toBe(
            false,
        );
    });

    test("reject malformed headers", () => {
        for (const header of [null, "", "abc", "1.2.3", "x.abc"]) {
            expect(verifyRequest(header, "", SECRET, NOW)).toBe(false);
        }
    });
});

describe("websiteClient", () => {
    function capture(response: Response) {
        const requests: { url: string; body: string; signature: string }[] = [];
        const fetchImpl = (async (url: string, init: RequestInit) => {
            requests.push({
                url,
                body: init.body as string,
                signature: (init.headers as Record<string, string>)[
                    "x-gateway-signature"
                ]!,
            });
            return response;
        }) as unknown as typeof fetch;
        return { requests, fetchImpl };
    }

    test("signs events and decodes the loaded state", async () => {
        const { requests, fetchImpl } = capture(
            Response.json({
                state: Buffer.from([1, 2, 3]).toString("base64"),
                hostId: "a",
                currentHostId: "b",
            }),
        );
        const site = websiteClient("https://uil.test/", SECRET, fetchImpl);
        expect(await site.load("r1")).toEqual({
            state: new Uint8Array([1, 2, 3]),
            hostId: "a",
            currentHostId: "b",
        });
        const [request] = requests;
        expect(request!.url).toBe("https://uil.test/api/collab/events");
        expect(JSON.parse(request!.body)).toEqual({
            type: "load",
            roomId: "r1",
        });
        expect(verifyRequest(request!.signature, request!.body, SECRET)).toBe(
            true,
        );
    });

    test("treats 404 as a deleted room and other errors as failures", async () => {
        const gone = websiteClient(
            "https://uil.test",
            SECRET,
            capture(new Response(null, { status: 404 })).fetchImpl,
        );
        expect(await gone.load("r1")).toBeNull();

        const down = websiteClient(
            "https://uil.test",
            SECRET,
            capture(new Response(null, { status: 502 })).fetchImpl,
        );
        expect(down.snapshot("r1", new Uint8Array([1]))).rejects.toThrow(
            "snapshot: HTTP 502",
        );
    });
});
