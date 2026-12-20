import { eq } from "drizzle-orm";
import { db } from "~/server/db";
import { alert, type AlertMetadata } from "~/server/db/schema/alerts";
import { user } from "~/server/db/schema/auth";

export type NewAlert = {
    content: string;
    /** Opened when the alert is clicked; a path on this site, e.g. "/request". */
    redirectUrl?: string;
    metadata: AlertMetadata;
};

/**
 * Sends the same alert to each user (none if the list is empty).
 *
 * Best-effort: alerts follow something that already happened (a request
 * saved, a status changed), so a failure is logged rather than thrown,
 * and that action still succeeds.
 */
export async function sendAlert(userIds: string[], newAlert: NewAlert) {
    if (userIds.length === 0) return;
    try {
        await db.insert(alert).values(
            userIds.map((userId) => ({
                userId,
                content: newAlert.content,
                redirectUrl: newAlert.redirectUrl ?? null,
                metadata: newAlert.metadata,
            })),
        );
    } catch (error) {
        console.error("Failed to send alert", newAlert.metadata, error);
    }
}

/** Sends an alert to every site admin. Best-effort, like `sendAlert`. */
export async function alertSiteAdmins(newAlert: NewAlert) {
    try {
        const admins = await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.role, "site-admin"));
        await sendAlert(
            admins.map((a) => a.id),
            newAlert,
        );
    } catch (error) {
        console.error("Failed to alert site admins", newAlert.metadata, error);
    }
}
