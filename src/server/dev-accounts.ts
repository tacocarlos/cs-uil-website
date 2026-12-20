import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { auth } from "auth";
import { db } from "~/server/db";
import { user } from "~/server/db/schema/auth";
import { member } from "~/server/db/schema/organization";
import { DEV_ACCOUNTS, type DevAccountKind } from "~/lib/auth/dev-accounts";
import { DEV_PASSWORD, devLoginEnabled } from "~/lib/auth/dev-login";
import { DEFAULT_ORGANIZATION, memberRoleFor } from "~/lib/auth/organizations";
import { ensureDefaultOrganization } from "~/server/organizations";

/**
 * Creates the dev account if it doesn't exist yet and makes sure it has the
 * right role, in the site and in the default school. Used by the sign-in
 * page's dev buttons and the seed script. Returns the account's user id.
 */
export async function ensureDevAccount(kind: DevAccountKind): Promise<string> {
    if (!devLoginEnabled()) {
        throw new Error("Dev login is disabled");
    }
    const account = DEV_ACCOUNTS[kind];
    if (!account) throw new Error(`Unknown dev account "${String(kind)}"`);

    const [existing] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, account.email))
        .limit(1);

    if (!existing) {
        await auth.api.signUpEmail({
            body: {
                name: account.name,
                email: account.email,
                username: account.username,
                password: DEV_PASSWORD,
            },
        });
    }

    // Role can't be set at sign-up (it's not user input), so set it here,
    // along with the matching role in the default school. The username is
    // set too, for dev accounts made before username sign-in existed.
    const [updated] = await db
        .update(user)
        .set({
            role: account.role,
            username: account.username,
            displayUsername: account.username,
        })
        .where(eq(user.email, account.email))
        .returning({ id: user.id });
    if (!updated) throw new Error(`Dev account ${account.email} is missing`);

    const role = memberRoleFor(account.role);
    await ensureDefaultOrganization();
    await db
        .insert(member)
        .values({
            id: randomUUID(),
            organizationId: DEFAULT_ORGANIZATION.id,
            userId: updated.id,
            role,
            createdAt: new Date(),
        })
        .onConflictDoUpdate({
            target: [member.organizationId, member.userId],
            set: { role },
        });

    return updated.id;
}
