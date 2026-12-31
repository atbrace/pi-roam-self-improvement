// The skill_manage tool against a real environment (NodeExecutionEnv): create writes the SKILL.md under
// <cwd>/.pi/skills/<name>/, patch replaces one occurrence only, delete removes the folder; bad names are refused.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { skillManageTool } from "../skill-manage.ts";

let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pi-roam-self-improvement-test-"));
});
afterEach(async () => {
	await rm(folder, { recursive: true, force: true });
});

/** Runs the tool with `args` against the environment in `folder`, returning its structured output. */
async function run(args: object) {
	const tool = skillManageTool();
	const env = new NodeExecutionEnv({ cwd: folder });
	// Not a review fork: the review log is skipped (commit answers false).
	const api = { env, now: () => Date.now(), conversationId: "c", commit: async () => false } as never;
	const result = (await tool.execute(args as never, api, context)) as { structuredOutput?: unknown };
	return result.structuredOutput as { action: string; name: string; path: string };
}

it("creates a skill under .pi/skills/<name>/SKILL.md", async () => {
	const out = await run({
		action: "create",
		name: "deploy-checks",
		description: "Run before deploying",
		body: "## Steps\n\nRun tests.",
	});
	assert.equal(out.action, "created");
	assert.equal(out.path, join(folder, ".pi", "skills", "deploy-checks", "SKILL.md"));
	const text = await readFile(out.path, "utf8");
	assert.match(text, /^---\nname: deploy-checks\ndescription: "Run before deploying"\n---\n/);
	assert.match(text, /Run tests\./);
});

it("patches one occurrence and refuses an ambiguous or missing old text", async () => {
	await run({ action: "create", name: "s", description: "d", body: "one two one" });
	await assert.rejects(run({ action: "patch", name: "s", old: "one", new: "1" }), /more than once/);
	await assert.rejects(run({ action: "patch", name: "s", old: "three", new: "3" }), /not found/);
	const out = await run({ action: "patch", name: "s", old: "two", new: "2" });
	assert.equal(out.action, "patched");
	const text = await readFile(join(folder, ".pi", "skills", "s", "SKILL.md"), "utf8");
	assert.match(text, /one 2 one/);
});

it("deletes the skill's folder", async () => {
	await run({ action: "create", name: "gone", description: "d", body: "b" });
	const out = await run({ action: "delete", name: "gone" });
	assert.equal(out.action, "deleted");
	await assert.rejects(stat(join(folder, ".pi", "skills", "gone")));
});

it("refuses an existing skill on create, a missing one on patch or delete, and a bad name", async () => {
	await run({ action: "create", name: "there", description: "d", body: "b" });
	await assert.rejects(run({ action: "create", name: "there", description: "d", body: "b" }), /exists already/);
	await assert.rejects(run({ action: "patch", name: "nope", old: "a", new: "b" }), /no skill nope/);
	await assert.rejects(run({ action: "delete", name: "nope" }), /no skill nope/);
	await assert.rejects(run({ action: "create", name: "../escape", description: "d", body: "b" }));
	// A folder without SKILL.md is not a skill: refused, not removed.
	await mkdir(join(folder, ".pi", "skills", "other"), { recursive: true });
	await writeFile(join(folder, ".pi", "skills", "other", "notes.txt"), "x");
	await assert.rejects(run({ action: "delete", name: "other" }), /no skill other/);
});
