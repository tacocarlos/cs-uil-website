import { and, eq, isNull, inArray } from "drizzle-orm";
import { decideActing, type ActingDecision } from "~/lib/auth/acting";
import { isBanActive } from "~/lib/auth/bans";
import { isTeacherRole } from "~/lib/auth/organizations";
import { isSiteAdmin } from "~/lib/auth/roles";
import { db } from "~/server/db";
import { actAsLog } from "~/server/db/schema/act-as";
import { session as sessionTable, user } from "~/server/db/schema/auth";
import { member } from "~/server/db/schema/organization";
import { getActiveMembership, isSchoolTeacher } from "~/server/organizations";

/** Looks up what `decideActing` needs. */
export async function mayActAs(
    actor: {
        user: { id: string; role?: string | null };
        session: { activeOrganizationId?: string | null };
    },
    targetId: string,
): Promise<ActingDecision> {
    const [membership, [target], memberships] = await Promise.all([
        getActiveMembership(actor),
        db
            .select({
                role: user.role,
                banned: user.banned,
                banExpires: user.banExpires,
            })
            .from(user)
            .where(eq(user.id, targetId))
            .limit(1),
        db
            .select({
                organizationId: member.organizationId,
                role: member.role,
                formerAt: member.formerAt,
            })
            .from(member)
            .where(eq(member.userId, targetId)),
    ]);
    const siteAdmin = isSiteAdmin(actor.user.role);
    if (!target && siteAdmin) {
        return { allowed: false, reason: "No such user." };
    }
    return decideActing({
        actor: {
            id: actor.user.id,
            siteAdmin,
            teachesAt: isSchoolTeacher(membership)
                ? membership.organizationId
                : null,
        },
        target: {
            id: targetId,
            siteAdmin: isSiteAdmin(target?.role),
            banned: !!target && isBanActive(target),
            teaches: memberships.some((m) => isTeacherRole(m.role)),
            studentAt: memberships
                .filter((m) => m.role === "member" && !m.formerAt)
                .map((m) => m.organizationId),
        },
    });
}

/**
 * Whether a session is limited to practice problems: someone other than
 * a site admin is acting as its user. Checks the actor's role as it is now.
 */
export async function isPracticeOnly(session: {
    impersonatedBy?: string | null;
}): Promise<boolean> {
    if (!session.impersonatedBy) return false;
    const [actor] = await db
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, session.impersonatedBy))
        .limit(1);
    return !isSiteAdmin(actor?.role);
}

/** Notes in the log that acting sessions were stopped. */
export async function recordActingEnded(sessionIds: string[]) {
    if (!sessionIds.length) return;
    await db
        .update(actAsLog)
        .set({ endedAt: new Date() })
        .where(
            and(
                inArray(actAsLog.sessionId, sessionIds),
                isNull(actAsLog.endedAt),
            ),
        );
}

/**
 * Stops `actorId` acting as anyone, e.g. when they're banned or no longer
 * teach at a school.
 */
export async function endActingBy(actorId: string) {
    const ended = await db
        .delete(sessionTable)
        .where(eq(sessionTable.impersonatedBy, actorId))
        .returning({ id: sessionTable.id });
    await recordActingEnded(ended.map((s) => s.id));
}
