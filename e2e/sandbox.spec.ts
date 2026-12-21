import { expect, test } from "@playwright/test";
import {
    cleanUp,
    ALICE,
    boardHasDrawing,
    drawRectangle,
    signIn,
} from "./helpers";

test.afterEach(cleanUp);

test("the sandbox whiteboard keeps its drawing across a reload", async ({
    browser,
}) => {
    const page = await signIn(browser, ALICE);
    await page.goto("/sandbox");
    await drawRectangle(page);
    await page.reload();
    expect(await boardHasDrawing(page)).toBe(true);
});
