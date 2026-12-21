import { defineConfig } from "@playwright/test";

/**
 * Browser tests for what unit tests can't reach: live room sync through
 * the gateway, the whiteboard, invites and toasts, signed in as the seeded
 * dev accounts.
 *
 * They run against a site that's already up, by default `npm run launch`
 * (the dev server on :3000 with a local gateway and the dev sign-in
 * buttons):
 *
 *   npm run launch          # in one terminal
 *   npm run e2e             # in another
 *   E2E_BASE_URL=http://localhost:3005 npm run e2e   # another server
 *
 * They use the installed Google Chrome (no browser download), and create
 * rooms and friend requests in that site's database, so never point them
 * at production. Not run in CI yet (it would need Postgres and the gateway).
 */
export default defineConfig({
    testDir: "./e2e",
    // The tests share the dev accounts, so one at a time.
    workers: 1,
    fullyParallel: false,
    timeout: 120_000,
    expect: { timeout: 30_000 },
    reporter: [["list"]],
    use: {
        baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
        channel: "chrome",
        headless: true,
        viewport: { width: 1400, height: 900 },
        actionTimeout: 30_000,
        navigationTimeout: 90_000,
        trace: "retain-on-failure",
    },
});
