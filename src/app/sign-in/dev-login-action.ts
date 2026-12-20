"use server";

import { DEV_ACCOUNTS, type DevAccountKind } from "~/lib/auth/dev-accounts";
import { DEV_PASSWORD } from "~/lib/auth/dev-login";
import { ensureDevAccount } from "~/server/dev-accounts";

/**
 * Creates the dev account on first use and makes sure it has the right
 * role, then returns its credentials for the client to sign in with (via
 * better-auth's normal username sign-in, so cookies are set as usual).
 */
export async function prepareDevAccount(
    kind: DevAccountKind,
): Promise<{ username: string; password: string }> {
    await ensureDevAccount(kind);
    return { username: DEV_ACCOUNTS[kind].username, password: DEV_PASSWORD };
}
