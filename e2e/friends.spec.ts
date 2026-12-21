import { expect, test } from "@playwright/test";
import { cleanUp, ALICE, BEN, BEN_USERNAME, row, signIn } from "./helpers";

test.afterEach(cleanUp);

test("a friend request pops up, and accepting it tells the sender", async ({
    browser,
}) => {
    const alice = await signIn(browser, ALICE);
    const ben = await signIn(browser, BEN);

    // Start apart (the seed makes them friends).
    await alice.goto("/friends");
    const friends = alice.locator("section").filter({
        has: alice.getByRole("heading", { name: "Your friends" }),
    });
    await expect(friends).toBeVisible();
    await expect(friends.getByText("Loading…")).toHaveCount(0);
    const friendRow = row(friends, BEN);
    if (await friendRow.count()) {
        await friendRow.getByRole("button", { name: "Remove" }).click();
        await alice
            .getByRole("alertdialog")
            .getByRole("button", { name: "Remove" })
            .click();
        await expect(friendRow).toHaveCount(0);
    }

    // Ben waits on another page; Alice asks.
    await ben.goto("/rooms");
    await ben.getByRole("heading", { name: "Rooms" }).waitFor();
    await ben.waitForTimeout(1500);
    await alice
        .getByLabel("Add someone by username or email")
        .fill(BEN_USERNAME);
    await alice.getByRole("button", { name: "Send request" }).click();
    const sent = alice.locator("section").filter({
        has: alice.getByRole("heading", { name: "Sent requests" }),
    });
    await expect(row(sent, BEN)).toBeVisible();
    // Off the Friends page, where its own alerts don't pop up.
    await alice.goto("/rooms");
    await alice.getByRole("heading", { name: "Rooms" }).waitFor();
    await alice.waitForTimeout(1500);

    const request = ben
        .locator("[data-sonner-toast]")
        .filter({ hasText: `${ALICE} sent you a friend request` });
    await expect(request).toBeVisible({ timeout: 25_000 });
    await request.getByRole("button", { name: "View" }).click();
    await ben.waitForURL("**/friends");
    await row(ben.locator("section").first(), ALICE)
        .getByRole("button", { name: "Accept" })
        .click();

    // Back to friends, and Alice hears about it.
    await expect(
        alice
            .locator("[data-sonner-toast]")
            .filter({ hasText: `${BEN} accepted your friend request` }),
    ).toBeVisible({ timeout: 25_000 });
});
