import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copies tldraw's static assets into the app's `public/` folder, so the editor
 * loads its fonts, icons, embed icons and translations from this deployment
 * rather than from `cdn.tldraw.com`. Without it the canvas draws shapes with
 * unlabelled text, because the label fonts are never fetched.
 *
 * The tldraw docs describe the same steps by hand: put the `fonts`, `icons`,
 * `embed-icons` and `translations` folders in the public path, then point the
 * editor at them with `assetUrls`. This script keeps that copy in step with
 * the installed package, and refuses to run when `@tldraw/assets` is not the
 * same version as `tldraw` itself — the versions must match.
 */

const appDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromApp = createRequire(join(appDirectory, "package.json"));

const assetFolders = ["fonts", "icons", "embed-icons", "translations"];
const marker = ".copied-version";

/** The installed package directory, found from one of its files. */
function packageRoot(entry) {
  let directory = dirname(requireFromApp.resolve(entry));
  while (!existsSync(join(directory, "package.json"))) {
    const parent = dirname(directory);
    if (parent === directory) throw new Error(`no package.json above ${entry}`);
    directory = parent;
  }
  return directory;
}

const tldrawRoot = packageRoot("tldraw");
const assetsRoot = packageRoot("@tldraw/assets/selfHosted.js");

const version = (root) => JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const tldrawVersion = version(tldrawRoot);
const assetsVersion = version(assetsRoot);

if (tldrawVersion !== assetsVersion) {
  console.error(
    `[tldraw-assets] tldraw is ${tldrawVersion} but @tldraw/assets is ${assetsVersion}; ` +
      "the two versions must match, or the editor asks for assets this copy does not have.",
  );
  process.exit(1);
}

const destination = join(appDirectory, "public", "tldraw");
const markerPath = join(destination, marker);

if (existsSync(markerPath) && readFileSync(markerPath, "utf8").trim() === tldrawVersion) {
  console.log(`[tldraw-assets] public/tldraw is up to date for ${tldrawVersion}`);
  process.exit(0);
}

mkdirSync(destination, { recursive: true });
for (const folder of assetFolders) {
  cpSync(join(assetsRoot, folder), join(destination, folder), { recursive: true, force: true });
}
writeFileSync(markerPath, `${tldrawVersion}\n`);

console.log(`[tldraw-assets] copied ${assetFolders.join(", ")} for ${tldrawVersion}`);
