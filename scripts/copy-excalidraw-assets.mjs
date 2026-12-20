// Copies the whiteboard's (Excalidraw's) fonts into public/excalidraw/, so
// the site serves them itself instead of Excalidraw fetching them from a
// public CDN (see EXCALIDRAW_ASSET_PATH in src/components/whiteboard/).
// Runs after every install; the copy isn't committed.
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
const to = join(root, "public/excalidraw/fonts");

if (!existsSync(from)) {
    console.warn(`Excalidraw fonts not found at ${from}; skipping.`);
} else {
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
    console.log("Copied Excalidraw fonts to public/excalidraw/fonts");
}
