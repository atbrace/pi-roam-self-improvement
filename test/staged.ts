// The plugin root to hand to `testServer`: a staged copy outside `node_modules`.
//
// Pi Roam's plugin build classifies a file under the plugin directory's own `node_modules` as outside the plugin's
// root; with `@earendil-works/pi-roam` installed as a devDependency that puts its published built-in contracts under
// `<root>/node_modules`, a flat plugin repository cannot rebuild them from its own tree. A copy of the plugin source
// outside `node_modules` builds against the running app's API files the same way an installed plugin does.
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../", import.meta.url));
const staged = mkdtempSync(join(tmpdir(), "self-improvement-plugin-"));
for (const name of readdirSync(source)) {
	if (name === "node_modules" || name === "test" || name === "package-lock.json" || name.startsWith(".")) continue;
	cpSync(join(source, name), join(staged, name), { recursive: true });
}
process.on("exit", () => {
	try {
		rmSync(staged, { recursive: true, force: true });
	} catch {
		// Best effort: the temporary folder is disposable.
	}
});

/** A staged copy of the plugin folder (source and manifest, no `node_modules`) for `testServer`. */
export const ROOT = staged;
