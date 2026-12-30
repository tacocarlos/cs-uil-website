import { expect, test, type Page } from "@playwright/test";
import { ALICE, cleanUp, signIn } from "./helpers";

const TEACHER = "Dev Teacher";
const ADMIN = "Admin Test";

test.afterEach(cleanUp);

/** Calls the site's own API as the page's user; returns status and body. */
function post(page: Page, path: string, body: unknown) {
    return page.evaluate(
        async ([path, body]) => {
            const res = await fetch(path as string, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
            });
            return { status: res.status, text: await res.text() };
        },
        [path, body],
    );
}

const toggleLeaderboard = (page: Page) =>
    post(page, "/api/trpc/user.setGlobalLeaderboardVisibility", {
        json: { visible: false },
    });

async function sessionOf(page: Page) {
    return page.evaluate(async () => {
        const res = await fetch("/api/auth/get-session");
        return (await res.json()) as {
            user: { id: string; name: string };
        } | null;
    });
}

const banner = (page: Page) =>
    page.getByRole("status").filter({ hasText: "as Dev" });

test("a teacher views the site as a student, without changing anything", async ({
    browser,
}) => {
    const page = await signIn(browser, TEACHER);
    const teacherId = (await sessionOf(page))!.user.id;
    await page.goto("/dashboard/teacher");
    await page
        .getByRole("button", { name: `View as ${ALICE}`, exact: true })
        .click();
    await page.waitForURL("**/dashboard/student");
    await expect(banner(page)).toContainText(`Viewing as ${ALICE} (view only)`);
    expect((await sessionOf(page))!.user.name).toBe(ALICE);

    // Refused through tRPC, better-auth, and for acting as someone else.
    expect((await toggleLeaderboard(page)).status).toBe(403);
    for (const [path, body] of [
        ["/api/auth/update-user", { name: "Changed" }],
        ["/api/auth/organization/set-active", { organizationId: null }],
        ["/api/auth/act-as/start", { userId: teacherId }],
    ] as const) {
        expect((await post(page, path, body)).status, path).toBe(403);
    }

    await banner(page).getByRole("button", { name: "Stop" }).click();
    await page.waitForURL("**/dashboard/teacher");
    await expect(banner(page)).toHaveCount(0);
    expect((await sessionOf(page))!.user.name).toBe(TEACHER);
});

test("a teacher can't act as a site admin, nor a student as anyone", async ({
    browser,
}) => {
    const admin = await signIn(browser, ADMIN);
    const teacher = await signIn(browser, TEACHER);
    const student = await signIn(browser, ALICE);
    const adminId = (await sessionOf(admin))!.user.id;
    const teacherId = (await sessionOf(teacher))!.user.id;

    const start = (page: Page, userId: string) =>
        post(page, "/api/auth/act-as/start", { userId });
    expect((await start(teacher, adminId)).status).toBe(403);
    expect((await start(student, teacherId)).status).toBe(403);
    // The admin plugin's own endpoint, which isn't logged, is off.
    const direct = await post(admin, "/api/auth/admin/impersonate-user", {
        userId: teacherId,
    });
    expect(direct.status).toBe(404);
});

test("a site admin acts as a user with full access, and it's logged", async ({
    browser,
}) => {
    const page = await signIn(browser, ADMIN);
    await page.goto("/admin/users");
    await page.getByRole("searchbox").fill(TEACHER);
    await page.getByRole("cell", { name: TEACHER }).click();
    await page.getByRole("button", { name: `Act as ${TEACHER}` }).click();
    await page.waitForURL("**/dashboard/teacher");
    await expect(banner(page)).toContainText(`Acting as ${TEACHER}`);
    expect((await toggleLeaderboard(page)).status).toBe(200);

    // One person at a time.
    const teacherId = (await sessionOf(page))!.user.id;
    const nested = await post(page, "/api/auth/act-as/start", {
        userId: teacherId,
    });
    expect(nested.status).toBe(400);

    await banner(page).getByRole("button", { name: "Stop" }).click();
    await page.waitForURL("**/admin/users");
    await page.goto("/admin/act-as");
    const latest = page.getByRole("row").nth(1);
    await expect(latest).toContainText(ADMIN);
    await expect(latest).toContainText(TEACHER);
    await expect(latest).toContainText("Full");
    await expect(latest).not.toContainText("In progress");
});

test("signing out while acting as someone signs out completely", async ({
    browser,
}) => {
    const page = await signIn(browser, TEACHER);
    await page.goto("/dashboard/teacher");
    await page
        .getByRole("button", { name: `View as ${ALICE}`, exact: true })
        .click();
    await expect(banner(page)).toBeVisible();
    expect((await post(page, "/api/auth/sign-out", {})).status).toBe(200);
    expect(await sessionOf(page)).toBeNull();
    const back = await post(page, "/api/auth/act-as/stop", {});
    expect(back.text).toContain('"restored":false');
    expect(await sessionOf(page)).toBeNull();
});
