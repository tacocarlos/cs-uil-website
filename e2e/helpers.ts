import {
    expect,
    type Browser,
    type BrowserContext,
    type Locator,
    type Page,
} from "@playwright/test";

/** The seeded dev accounts (dev-scripts/seed-dummy-data.ts), as named on the sign-in page. */
export const ALICE = "Dev Student";
export const BEN = "Dev Student 2";
export const BEN_USERNAME = "dev_student_2";

// What each test opened and created, for cleanUp.
const contexts: BrowserContext[] = [];
const rooms: { page: Page; roomId: string }[] = [];

/** Deletes a room through the site's API, as `page`'s user (its host). */
async function deleteRoom(page: Page, roomId: string) {
    await page.evaluate(async (id) => {
        await fetch("/api/trpc/collab.delete", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ json: { roomId: id } }),
        });
    }, roomId);
}

/**
 * Deletes the rooms the test started (so it stays under the limit on new
 * rooms per hour, and the database stays tidy) and closes its browsers.
 * Call from `test.afterEach`.
 */
export async function cleanUp() {
    for (const { page, roomId } of rooms.splice(0)) {
        if (page.isClosed()) continue;
        await deleteRoom(page, roomId).catch(() => undefined);
    }
    for (const context of contexts.splice(0)) {
        await context.close().catch(() => undefined);
    }
}

/** Remembers a room `page`'s user started, for cleanUp. */
export function trackRoom(page: Page, url = page.url()) {
    const roomId = new URL(url).pathname.split("/").pop()!;
    rooms.push({ page, roomId });
}

/** A fresh browser context signed in as `account`, with clipboard access. */
export async function signIn(browser: Browser, account: string) {
    const context = await browser.newContext({
        permissions: ["clipboard-read", "clipboard-write"],
    });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto("/sign-in");
    await page
        .getByRole("button", { name: `Sign in as ${account}`, exact: true })
        .click();
    await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
    return page;
}

/** A list row containing exactly `name`. */
export function row(scope: Page | Locator, name: string) {
    const page = "page" in scope ? scope.page() : scope;
    return scope.locator("li").filter({
        has: page.getByText(name, { exact: true }),
    });
}

const ROOM_URL = /\/rooms\/[0-9a-f-]{36}$/;

/** Starts a sandbox room from the Rooms page; returns its URL. */
export async function startSandboxRoom(page: Page) {
    await page.goto("/rooms");
    await page.getByRole("button", { name: "New sandbox room" }).click();
    await page.getByRole("button", { name: "Start room" }).click();
    await page.waitForURL(ROOM_URL);
    trackRoom(page);
    return page.url();
}

/** Waits until a newly opened room page is ready. */
export async function waitForRoom(page: Page, url: string | RegExp = ROOM_URL) {
    await page.waitForURL(url);
    await page.getByTitle("Members and rules").waitFor();
}

/** Opens the members panel and waits for host controls (from the gateway). */
export async function openMembersPanel(page: Page) {
    await page.getByTitle("Members and rules").click();
    return page.getByRole("dialog");
}

/** Turns on (if needed) and returns the room's join link. Panel must be open. */
export async function joinLink(page: Page) {
    const field = page.getByRole("textbox", { name: "Join link" });
    if (!(await field.isVisible())) {
        await page.getByRole("button", { name: "Copy join link" }).click();
    }
    return field.inputValue();
}

/** Joins a room through its join link. */
export async function joinByLink(page: Page, link: string) {
    await page.goto(link);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await waitForRoom(page, link.replace(/\?.*$/, ""));
}

/** Replaces the code in the page's editor with `code`. */
export async function replaceCode(page: Page, code: string) {
    const editor = page.locator(".monaco-editor").first();
    await editor.waitFor();
    // Monaco takes a moment to accept input after it appears.
    await expect(page.locator(".monaco-editor .view-lines")).toBeVisible();
    await editor.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(code);
}

/** Switches to the whiteboard and draws a rectangle in the middle. */
export async function drawRectangle(page: Page) {
    await page.getByRole("radio", { name: "Whiteboard" }).click();
    const canvas = page.locator(".excalidraw canvas").first();
    await canvas.waitFor();
    const box = (await canvas.boundingBox())!;
    await page.getByTitle(/^Rectangle/).click();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x - 150, y - 90);
    await page.mouse.down();
    await page.mouse.move(x + 150, y + 90, { steps: 10 });
    await page.mouse.up();
    // Saving is batched.
    await page.waitForTimeout(800);
    await page.getByRole("radio", { name: "Code" }).click();
}

/** A unique marker to type and look for. */
export const marker = (label: string) => `${label}-${Date.now()}`;

/**
 * Whether the page's whiteboard has a drawing: selecting everything shows
 * the shape properties panel only when there's something to select.
 */
export async function boardHasDrawing(page: Page) {
    await page.getByRole("radio", { name: "Whiteboard" }).click();
    const canvas = page.locator(".excalidraw canvas").last();
    await canvas.waitFor();
    // Synced elements arrive just after the board appears.
    await page.waitForTimeout(1500);
    await page.getByTitle(/^Selection/).click();
    // An empty spot, clear of the toolbars and menus.
    const box = (await canvas.boundingBox())!;
    await canvas.click({
        position: { x: box.width * 0.85, y: box.height * 0.5 },
    });
    await page.keyboard.press("ControlOrMeta+a");
    const shown = await page
        .getByText("Stroke", { exact: true })
        .first()
        .isVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: "Code" }).click();
    return shown;
}
