import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signs requests between the website and the LSP gateway (collab callbacks
 * from the gateway, kicks from the website), with the same shared secret as
 * connection tokens. Header format:
 * `<unix seconds>.<base64url(HMAC-SHA256(secret, message))>`, where the
 * message is the context, the timestamp and the body. The gateway has a copy
 * (`lsp-gateway/src/signature.ts`); keep the two in sync.
 */
export const SIGNATURE_HEADER = "x-gateway-signature";

// Keeps a request signature from ever being valid as anything else signed
// with the same secret (e.g. a connection token).
const CONTEXT = "lsp-gateway-request";
const MAX_SKEW_SECONDS = 60;

function mac(secret: string, timestamp: number, body: string): Buffer {
    return createHmac("sha256", secret)
        .update(`${CONTEXT}\n${timestamp}\n${body}`)
        .digest();
}

export function signRequest(
    body: string,
    secret: string,
    now = Date.now(),
): string {
    const timestamp = Math.floor(now / 1000);
    return `${timestamp}.${mac(secret, timestamp, body).toString("base64url")}`;
}

export function verifyRequest(
    header: string | null,
    body: string,
    secret: string,
    now = Date.now(),
): boolean {
    const [rawTimestamp, signature, ...rest] = (header ?? "").split(".");
    if (!rawTimestamp || !signature || rest.length > 0) return false;
    const timestamp = Number(rawTimestamp);
    if (!Number.isInteger(timestamp)) return false;
    if (Math.abs(now / 1000 - timestamp) > MAX_SKEW_SECONDS) return false;

    const expected = mac(secret, timestamp, body);
    const actual = Buffer.from(signature, "base64url");
    return (
        actual.length === expected.length && timingSafeEqual(actual, expected)
    );
}
