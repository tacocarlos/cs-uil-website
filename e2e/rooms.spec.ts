import { expect, test } from "@playwright/test";
import {
    cleanUp,
    ALICE,
    BEN,
    boardHasDrawing,
    drawRectangle,
    joinByLink,
    joinLink,
    marker,
    openMembersPanel,
    replaceCode,
    row,
    signIn,
    startSandboxRoom,
    trackRoom,
    waitForRoom,
} from "./helpers";

test.afterEach(cleanUp);

test.describe("join links", () => {
    test("join by link; reset stops old links; signed out keeps the link", async ({
        browser,
    }) => {
        const alice = await signIn(browser, ALICE);
        const ben = await signIn(browser, BEN);

        const roomUrl = await startSandboxRoom(alice);
        await waitForRoom(alice);
        await openMembersPanel(alice);
        const link = await joinLink(alice);
        expect(link).toContain(`${roomUrl}?join=`);
        expect(await alice.evaluate(() => navigator.clipboard.readText())).toBe(
            link,
        );

        await joinByLink(ben, link);
        // The code isn't left in the address bar.
        expect(ben.url()).toBe(roomUrl);

        // Signed out: Sign in comes back to the link.
        const stranger = await (await browser.newContext()).newPage();
        await stranger.goto(link);
        await expect(
            stranger.getByRole("link", { name: "Sign in" }).last(),
        ).toHaveAttribute(
            "href",
            `/sign-in?next=${encodeURIComponent(link.replace(/^https?:\/\/[^/]+/, ""))}`,
        );
        await stranger.context().close();

        // Reset: someone who left can't use the old link.
        await alice.getByRole("button", { name: "Reset link" }).click();
        await expect(
            alice.getByRole("textbox", { name: "Join link" }),
        ).not.toHaveValue(link);
        await openMembersPanel(ben);
        await ben.getByRole("button", { name: "Leave room" }).click();
        await ben
            .getByRole("alertdialog")
            .getByRole("button", { name: "Leave" })
            .click();
        await ben.getByRole("button", { name: "No thanks" }).click();
        await ben.waitForURL("**/rooms");
        await ben.goto(link);
        await expect(
            ben.getByText("This join link no longer works"),
        ).toBeVisible();
    });
});

test.describe("invites", () => {
    test("a toast with Join, the bell badge, and the Invites list", async ({
        browser,
    }) => {
        const alice = await signIn(browser, ALICE);
        const ben = await signIn(browser, BEN);
        await ben.goto("/rooms");
        await ben.getByRole("heading", { name: "Rooms" }).waitFor();
        // Let the toaster take in what's already waiting.
        await ben.waitForTimeout(1500);

        const invite = async () => {
            const url = await startSandboxRoom(alice);
            await waitForRoom(alice);
            const panel = await openMembersPanel(alice);
            await row(panel, BEN)
                .getByRole("button", { name: "Invite" })
                .click();
            await alice.keyboard.press("Escape");
            return url;
        };

        const first = await invite();
        const toast = ben
            .locator("[data-sonner-toast]")
            .filter({ hasText: `${ALICE} invited you` });
        await expect(toast).toBeVisible({ timeout: 25_000 });
        await expect(
            ben.getByRole("button", { name: /Notifications, \d+ unread/ }),
        ).toBeVisible();
        await expect(
            ben.getByRole("heading", { name: "Invites" }),
        ).toBeVisible();
        await toast.getByRole("button", { name: "Join" }).click();
        await waitForRoom(ben, first);

        // Declining from the list.
        await invite();
        await ben.goto("/rooms");
        await ben.getByRole("button", { name: "Decline" }).first().click();
        await expect(
            ben.getByRole("heading", { name: "Invites" }),
        ).toBeHidden();
    });
});

test.describe("taking work in and out of rooms", () => {
    test("a room starts from the sandbox's code and drawing", async ({
        browser,
    }) => {
        const alice = await signIn(browser, ALICE);
        const code = marker("carried");
        await alice.goto("/sandbox");
        await replaceCode(alice, `// ${code}`);
        await drawRectangle(alice);

        await alice.getByRole("button", { name: "Start a room" }).click();
        await expect(
            alice.getByRole("switch", { name: /Start with my code/ }),
        ).toBeChecked();
        await alice.getByRole("button", { name: "Start room" }).click();
        await waitForRoom(alice);
        trackRoom(alice);
        await expect(alice.getByText(code)).toBeVisible();

        // Teammates get it too.
        await openMembersPanel(alice);
        const link = await joinLink(alice);
        const ben = await signIn(browser, BEN);
        await joinByLink(ben, link);
        await expect(ben.getByText(code)).toBeVisible();
        expect(await boardHasDrawing(ben)).toBe(true);

        // With the switch off, a room starts fresh.
        await alice.goto("/sandbox");
        await alice.getByRole("button", { name: "Start a room" }).click();
        await alice.getByRole("switch", { name: /Start with my code/ }).click();
        await alice.getByRole("button", { name: "Start room" }).click();
        await waitForRoom(alice);
        trackRoom(alice);
        await alice.waitForTimeout(3000);
        await expect(alice.getByText(code)).toHaveCount(0);
    });

    test("leaving offers a copy; the host's delete saves one; members get one on delete", async ({
        browser,
    }) => {
        const alice = await signIn(browser, ALICE);
        const ben = await signIn(browser, BEN);
        await startSandboxRoom(alice);
        await waitForRoom(alice);
        await openMembersPanel(alice);
        const link = await joinLink(alice);
        await alice.keyboard.press("Escape");
        await joinByLink(ben, link);

        // Ben writes something, leaves, and keeps a copy.
        const bens = marker("ben-copy");
        await replaceCode(ben, `// ${bens}`);
        await expect(alice.getByText(bens)).toBeVisible();
        await openMembersPanel(ben);
        await ben.getByRole("button", { name: "Leave room" }).click();
        await ben
            .getByRole("alertdialog")
            .getByRole("button", { name: "Leave" })
            .click();
        await ben.getByRole("button", { name: "Save copy" }).click();
        await ben.waitForURL("**/rooms");
        await ben.goto("/sandbox");
        await expect(ben.getByText(bens)).toBeVisible();

        // Ben rejoins; Alice deletes the room, keeping a copy (the default).
        await joinByLink(ben, link);
        const alices = marker("alice-copy");
        await replaceCode(alice, `// ${alices}`);
        await expect(ben.getByText(alices)).toBeVisible();
        await openMembersPanel(alice);
        await alice.getByRole("button", { name: "Delete room" }).click();
        const confirm = alice.getByRole("alertdialog");
        await expect(
            confirm.getByRole("switch", { name: "Save a copy to my editor" }),
        ).toBeChecked();
        await confirm.getByRole("button", { name: "Delete room" }).click();
        await alice.waitForURL("**/rooms");
        await alice.goto("/sandbox");
        await expect(alice.getByText(alices)).toBeVisible();

        // Ben was in the room: he's offered a copy too.
        await expect(ben.getByText("This room was deleted.")).toBeVisible();
        await expect(
            ben.getByRole("heading", { name: "Save a copy to your editor?" }),
        ).toBeVisible();
        await ben.getByRole("button", { name: "No thanks" }).click();
    });
});
