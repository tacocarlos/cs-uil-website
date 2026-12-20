import { randomBytes, timingSafeEqual } from "node:crypto";
import type { InviteStatus } from "~/server/db/schema/collab";
import type { RoomRules } from "~/lib/collab/rulesets";

/** A new secret for a room's join link: 16 URL-safe characters. */
export function newJoinCode() {
    return randomBytes(12).toString("base64url");
}

/** Whether `given` is the room's current join code (and the link is on). */
export function sameJoinCode(current: string | null, given: string) {
    if (!current) return false;
    const a = Buffer.from(current);
    const b = Buffer.from(given);
    return a.length === b.length && timingSafeEqual(a, b);
}

export type LinkJoin =
    /** Add them to the room. */
    | "join"
    /** Nothing to do. */
    | "already-member"
    /** Wrong or reset code, the link is off, or the room has no links. */
    | "invalid"
    /** The host removed them; a link doesn't undo that. */
    | "removed"
    | "full";

/** What opening a room's join link does for someone. */
export function decideLinkJoin(state: {
    rules: Pick<RoomRules, "join" | "maxParticipants">;
    codeMatches: boolean;
    isMember: boolean;
    inviteStatus: InviteStatus | undefined;
    memberCount: number;
}): LinkJoin {
    if (state.rules.join !== "invited" || !state.codeMatches) return "invalid";
    if (state.isMember) return "already-member";
    if (state.inviteStatus === "revoked") return "removed";
    if (state.memberCount >= state.rules.maxParticipants) return "full";
    return "join";
}
