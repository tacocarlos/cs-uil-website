import { createAuthClient } from "better-auth/react";
import {
    adminClient,
    inferAdditionalFields,
    organizationClient,
    usernameClient,
} from "better-auth/client/plugins";
import type { BetterAuthClientPlugin } from "better-auth/client";
import { type auth } from "auth";
import type { actAs as actAsPlugin } from "~/server/act-as-plugin";
import { accessControl, adminPluginRoles } from "~/lib/auth/permissions";

const actAsClient = {
    id: "act-as",
    $InferServerPlugin: {} as ReturnType<typeof actAsPlugin>,
    pathMethods: { "/act-as/start": "POST", "/act-as/stop": "POST" },
} satisfies BetterAuthClientPlugin;

export const {
    signIn,
    signUp,
    signOut,
    useSession,
    useActiveMember,
    useListOrganizations,
    organization,
    admin,
    actAs,
} = createAuthClient({
    plugins: [
        inferAdditionalFields<typeof auth>(),
        organizationClient(),
        adminClient({ ac: accessControl, roles: adminPluginRoles }),
        usernameClient(),
        actAsClient,
    ],
});
