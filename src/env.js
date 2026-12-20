import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
    /**
     * Specify your server-side environment variables schema here. This way you can ensure the app
     * isn't built with invalid env vars.
     */
    server: {
        DATABASE_URL: z.url(),
        BETTER_AUTH_URL: z.url(),
        BETTER_AUTH_SECRET: z.string(),

        // OAuth sign-in. Each provider is on when both of its variables are
        // set and off when both are unset; setting only one stops startup
        // (src/lib/auth/oauth-providers.ts).
        GOOGLE_CLIENT_ID: z.string().optional(),
        GOOGLE_CLIENT_SECRET: z.string().optional(),
        GITHUB_CLIENT_ID: z.string().optional(),
        GITHUB_CLIENT_SECRET: z.string().optional(),
        MICROSOFT_CLIENT_ID: z.string().optional(),
        MICROSOFT_CLIENT_SECRET: z.string().optional(),

        NODE_ENV: z
            .enum(["development", "test", "production"])
            .default("development"),
        JUDGE_URL: z.url(),
        BASE_URL: z.url(),

        // LSP gateway (lsp-gateway/). Both unset = editor runs without code
        // intelligence. URL is the WebSocket base, e.g. wss://lsp.example.com
        LSP_GATEWAY_URL: z.url().optional(),
        LSP_GATEWAY_SECRET: z.string().min(32).optional(),

        // Authorizes scheduled jobs (`Authorization: Bearer <secret>`), e.g.
        // the daily cleanup of inactive rooms. Unset = those routes are off.
        CRON_SECRET: z.string().min(16).optional(),

        // Development only: comma-separated host:port of databases where the
        // fake "Dev Student"/"Dev Teacher" logins may be used.
        DEV_LOGIN_DATABASE_HOSTS: z.string().optional(),
    },

    /**
     * Specify your client-side environment variables schema here. This way you can ensure the app
     * isn't built with invalid env vars. To expose them to the client, prefix them with
     * `NEXT_PUBLIC_`.
     */
    client: {
        // NEXT_PUBLIC_CLIENTVAR: z.string(),
        NEXT_PUBLIC_BASE_URL: z.url(),
    },

    /**
     * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
     * middlewares) or client-side so we need to destruct manually.
     */
    runtimeEnv: {
        DATABASE_URL: process.env.DATABASE_URL,
        BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
        BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
        BASE_URL: process.env.BASE_URL,
        NEXT_PUBLIC_BASE_URL: process.env.BASE_URL,
        GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
        GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID,
        GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET,
        MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID,
        MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET,
        NODE_ENV: process.env.NODE_ENV,
        JUDGE_URL: process.env.JUDGE_URL,
        LSP_GATEWAY_URL: process.env.LSP_GATEWAY_URL,
        LSP_GATEWAY_SECRET: process.env.LSP_GATEWAY_SECRET,
        DEV_LOGIN_DATABASE_HOSTS: process.env.DEV_LOGIN_DATABASE_HOSTS,
        CRON_SECRET: process.env.CRON_SECRET,
        // NEXT_PUBLIC_CLIENTVAR: process.env.NEXT_PUBLIC_CLIENTVAR,
    },
    /**
     * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
     * useful for Docker builds.
     */
    skipValidation: !!process.env.SKIP_ENV_VALIDATION,
    /**
     * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
     * `SOME_VAR=''` will throw an error.
     */
    emptyStringAsUndefined: true,
});
