import type { AlertMetadata } from "~/server/db/schema/alerts";

type RecentAlert = {
    id: number;
    content: string;
    redirectUrl: string | null;
    metadata: AlertMetadata | null;
};

export type AlertNotice = {
    text: string;
    /** Join a room, or open the alert's page. */
    action:
        | { kind: "join"; roomId: string }
        | { kind: "open"; label: string; href: string }
        | null;
};

/**
 * The pop-up for a new alert, or null for kinds that only go to the bell
 * (feature request updates, which aren't time-sensitive).
 */
export function noticeFor(alert: RecentAlert): AlertNotice | null {
    const metadata = alert.metadata;
    if (metadata?.kind === "room-invite") {
        return {
            text: alert.content,
            action: { kind: "join", roomId: metadata.roomId },
        };
    }
    if (metadata?.kind === "friend-request") {
        return {
            text: alert.content,
            action: alert.redirectUrl
                ? { kind: "open", label: "View", href: alert.redirectUrl }
                : null,
        };
    }
    if (metadata?.kind === "friend-accepted")
        return { text: alert.content, action: null };
    return null;
}
