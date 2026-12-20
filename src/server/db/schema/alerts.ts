import { index } from "drizzle-orm/pg-core";
import createTable, { cascadeFk } from "./createTable";
import { user } from "./auth";

/** A site admin responded to (or changed the status of) the user's request. */
type UserFeatureRequestMetadata = {
    kind: "user-feature-request";
    featureRequestId: number;
};

/** Someone submitted a feature request (sent to site admins). */
type AdminFeatureRequestMetadata = {
    kind: "admin-feature-request";
    featureRequestId: number;
};

/** Someone invited the user to a collaborative room. */
type RoomInviteMetadata = {
    kind: "room-invite";
    roomId: string;
    invitedBy: string;
};

/** Someone sent the user a friend request. */
type FriendRequestMetadata = {
    kind: "friend-request";
    fromUserId: string;
};

/** Someone accepted the user's friend request. */
type FriendAcceptedMetadata = {
    kind: "friend-accepted";
    userId: string;
};

/** What an alert is about. */
export type AlertMetadata =
    | UserFeatureRequestMetadata
    | AdminFeatureRequestMetadata
    | RoomInviteMetadata
    | FriendRequestMetadata
    | FriendAcceptedMetadata;

export type AlertKind = AlertMetadata["kind"];

/**
 * A notification for one user, shown under the navbar's bell. `content` is
 * the text shown; clicking it marks it read and opens `redirectUrl`.
 * Dismissing sets `deletedAt`.
 */
export const alert = createTable(
    "alert",
    (d) => ({
        id: d.serial().primaryKey(),
        userId: d.text().notNull(),
        createdAt: d.timestamp().notNull().defaultNow(),
        updatedAt: d
            .timestamp()
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
        deletedAt: d.timestamp(),
        readAt: d.timestamp(),
        content: d.text().notNull(),
        redirectUrl: d.text(),
        metadata: d.jsonb().$type<AlertMetadata>(),
    }),
    (t) => [
        cascadeFk("alert_user_id_fk", t.userId, user.id),
        index("alert_user_idx").on(t.userId, t.readAt),
    ],
);

export type Alert = typeof alert.$inferSelect;
