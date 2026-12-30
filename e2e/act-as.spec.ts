import { expect, test, type Page } from "@playwright/test";
import { ALICE, BEN, cleanUp, marker, replaceCode, signIn } from "./helpers";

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

test("a teacher opens a student's account for practice only", async ({
    browser,
}) => {
    const page = await signIn(browser, TEACHER);
    const teacherId = (await sessionOf(page))!.user.id;
    await page.goto("/dashboard/teacher");
    await page
        .getByRole("button", { name: `Act as ${ALICE}`, exact: true })
        .click();
    await page.waitForURL("**/dashboard/student");
    await expect(banner(page)).toContainText(
        `Acting as ${ALICE} (practice only)`,
    );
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

test("each student has their own drafts on the teacher's computer", async ({
    browser,
}) => {
    const page = await signIn(browser, TEACHER);
    const actAs = async (name: string) => {
        await page.goto("/dashboard/teacher");
        await page
            .getByRole("button", { name: `Act as ${name}`, exact: true })
            .click();
        await expect(banner(page)).toContainText(name);
    };
    const stop = async () => {
        await banner(page).getByRole("button", { name: "Stop" }).click();
        await page.waitForURL("**/dashboard/teacher");
    };
    const code = page.locator(".monaco-editor .view-lines");
    const secret = marker("alice");

    await actAs(ALICE);
    await page.goto("/sandbox");
    await replaceCode(page, `# ${secret}`);
    await expect(code).toContainText(secret);
    await stop();

    await actAs(BEN);
    await page.goto("/sandbox");
    await expect(code).not.toBeEmpty();
    await expect(code).not.toContainText(secret);
    await stop();

    await page.goto("/sandbox");
    await expect(code).not.toBeEmpty();
    await expect(code).not.toContainText(secret);

    // Still there when the same student comes back.
    await actAs(ALICE);
    await page.goto("/sandbox");
    await expect(code).toContainText(secret);
    await stop();
});

test("a student's submission on the teacher's computer is theirs, and labelled", async ({
    browser,
}) => {
    const page = await signIn(browser, TEACHER);
    await page.goto("/dashboard/teacher");
    await page
        .getByRole("button", { name: `Act as ${ALICE}`, exact: true })
        .click();
    await expect(banner(page)).toBeVisible();

    // A problem they haven't solved (Submit is off on solved ones).
    const problemId = await page.evaluate(async () => {
        const get = async (path: string) =>
            (
                (await (await fetch(`/api/trpc/${path}`)).json()) as {
                    result: { data: { json: unknown } };
                }
            ).result.data.json;
        const problems = (await get("problem.getMinimalProblems")) as {
            id: number;
        }[];
        const progress = (await get(
            "submission.getMyProblemProgress",
        )) as Record<number, unknown>;
        return problems.find((p) => !progress[p.id])!.id;
    });
    await page.goto(`/resources/past-problem/${problemId}`);
    await replaceCode(page, "# not a solution");
    await page.getByRole("button", { name: /^Run/ }).click();
    await expect(page.getByText("Program has finished running.")).toBeVisible();
    await page.getByRole("button", { name: /^Submit/ }).click();
    await expect(page.getByText(/Submitted Code - /)).toBeVisible();

    await banner(page).getByRole("button", { name: "Stop" }).click();
    await page.waitForURL("**/dashboard/teacher");
    const latest = page
        .getByRole("row")
        .filter({ hasText: `in ${TEACHER}'s session` })
        .first();
    await expect(latest).toContainText(ALICE);
    await latest.getByRole("link", { name: "View" }).click();
    await expect(page.getByText(`${TEACHER}'s session`)).toBeVisible();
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
        .getByRole("button", { name: `Act as ${ALICE}`, exact: true })
        .click();
    await expect(banner(page)).toBeVisible();
    expect((await post(page, "/api/auth/sign-out", {})).status).toBe(200);
    expect(await sessionOf(page)).toBeNull();
    const back = await post(page, "/api/auth/act-as/stop", {});
    expect(back.text).toContain('"restored":false');
    expect(await sessionOf(page)).toBeNull();
});
