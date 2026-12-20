import { describe, expect, test } from "vitest";
import * as gateway from "../../../lsp-gateway/src/signature";
import {
    SIGNATURE_HEADER,
    signRequest,
    verifyRequest,
} from "./gateway-signature";
import { gatewayEventSchema, gatewayHttpUrl } from "./gateway-events";

const SECRET = "s".repeat(32);
const NOW = 1_800_000_000_000;

describe("gateway request signatures", () => {
    test("match the gateway's copy in both directions", () => {
        expect(SIGNATURE_HEADER).toBe(gateway.SIGNATURE_HEADER);
        const fromWebsite = signRequest('{"a":1}', SECRET, NOW);
        expect(gateway.verifyRequest(fromWebsite, '{"a":1}', SECRET, NOW)).toBe(
            true,
        );
        const fromGateway = gateway.signRequest('{"a":1}', SECRET, NOW);
        expect(verifyRequest(fromGateway, '{"a":1}', SECRET, NOW)).toBe(true);
    });

    test("reject tampering, other secrets and stale timestamps", () => {
        const header = signRequest("body", SECRET, NOW);
        expect(verifyRequest(header, "body!", SECRET, NOW)).toBe(false);
        expect(verifyRequest(header, "body", "t".repeat(32), NOW)).toBe(false);
        expect(verifyRequest(header, "body", SECRET, NOW - 61_000)).toBe(false);
        expect(verifyRequest(null, "body", SECRET, NOW)).toBe(false);
    });
});

describe("gatewayEventSchema", () => {
    test("accepts each event", () => {
        for (const event of [
            { type: "load", roomId: "r" },
            { type: "snapshot", roomId: "r", state: "AQID" },
            { type: "presence", roomId: "r", userIds: [] },
            { type: "host", roomId: "r", userId: "u" },
        ]) {
            expect(gatewayEventSchema.safeParse(event).success).toBe(true);
        }
    });

    test("rejects malformed events", () => {
        for (const event of [
            { type: "snapshot", roomId: "r", state: "not base64!" },
            { type: "presence", roomId: "r", userIds: [""] },
            { type: "host", roomId: "", userId: "u" },
            { type: "drop-tables", roomId: "r" },
        ]) {
            expect(gatewayEventSchema.safeParse(event).success).toBe(false);
        }
    });
});

describe("gatewayHttpUrl", () => {
    test("swaps the WebSocket scheme for HTTP", () => {
        expect(gatewayHttpUrl("wss://lsp.example.com")).toBe(
            "https://lsp.example.com",
        );
        expect(gatewayHttpUrl("ws://localhost:3100/")).toBe(
            "http://localhost:3100",
        );
    });
});
