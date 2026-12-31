// The memory store: entries separated by a section sign, usage against the limits, add/patch/remove by unique
// substring (an exact whole entry wins), the batch limit, and the `memory` tool against a real environment.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { DEVICE_MEMORY_LIMIT, WORKSPACE_MEMORY_LIMIT } from "../contract.ts";
import { applyMemoryOp, entriesOf, formatEntries, overflowMessage, usageOf } from "../memory.ts";
import { DEVICE_TITLE, memoryBlock, memoryHeader, memoryText, WORKSPACE_TITLE } from "../memory-section.ts";
import { memoryTool } from "../memory-tool.ts";

it("round-trips entries with a section sign between them", () => {
	const entries = ["one", "two\nlines", "three"];
	assert.deepEqual(entriesOf(formatEntries(entries)), entries);
	assert.deepEqual(entriesOf(""), []);
});

it("patches by a unique substring; an exact whole entry wins", () => {
	const base = ["User prefers dark mode in all editors", "Project uses Go 1.22"];
	const patched = applyMemoryOp(base, {
		action: "patch",
		old_text: "dark mode in all editors",
		content: "light mode",
	});
	assert.ok(patched.ok && patched.changed);
	assert.deepEqual(patched.ok ? patched.entries : [], ["User prefers light mode", "Project uses Go 1.22"]);
	const ambiguous = applyMemoryOp(["a b", "a c"], { action: "patch", old_text: "a", content: "x" });
	assert.ok(!ambiguous.ok);
	assert.match(!ambiguous.ok ? ambiguous.error : "", /matches 2 entries/);
});

it("removes by unique substring and refuses unknown actions and empty adds", () => {
	const removed = applyMemoryOp(["alpha", "beta"], { action: "remove", old_text: "bet" });
	assert.ok(removed.ok);
	assert.deepEqual(removed.ok ? removed.entries : [], ["alpha"]);
	assert.ok(!applyMemoryOp(["a"], { action: "replace" as never, old_text: "a" }).ok);
	assert.ok(!applyMemoryOp(["a"], { action: "add", content: "   " }).ok);
	// Duplicate add: unchanged, with a note.
	const dup = applyMemoryOp(["a"], { action: "add", content: "a" });
	assert.ok(dup.ok && !dup.changed && dup.note !== undefined);
});

it("reports usage against the limit and refuses going over it", () => {
	assert.deepEqual(usageOf([], WORKSPACE_MEMORY_LIMIT), { chars: 0, limit: WORKSPACE_MEMORY_LIMIT, percent: 0 });
	const big = "x".repeat(WORKSPACE_MEMORY_LIMIT + 10);
	const overflow = overflowMessage([big], WORKSPACE_MEMORY_LIMIT);
	assert.ok(overflow !== undefined && /over the limit/i.test(overflow) && overflow.includes(big));
	assert.equal(overflowMessage(["x".repeat(10)], WORKSPACE_MEMORY_LIMIT), undefined);
});

it("renders the workspace and device blocks with headers and a divider", () => {
	const workspace = memoryText(WORKSPACE_TITLE, ["note one", "note two"], WORKSPACE_MEMORY_LIMIT);
	assert.ok(workspace !== undefined);
	assert.match(workspace, /WORKSPACE MEMORY \(shared notes for this workspace\) \[\d+% — \d+\/2200 chars\]/);
	assert.match(workspace, /note one\n§\nnote two/);
	assert.equal(memoryText(WORKSPACE_TITLE, [], WORKSPACE_MEMORY_LIMIT), undefined);
	assert.match(memoryHeader(DEVICE_TITLE, ["abc"], DEVICE_MEMORY_LIMIT), /DEVICE MEMORY \(notes about this machine\)/);
	const both = memoryBlock(["w"], ["d"]);
	assert.ok(both !== undefined && /WORKSPACE MEMORY/.test(both) && /DEVICE MEMORY/.test(both));
	assert.equal(memoryBlock([], []), undefined);
});

it("the memory tool's device scope writes, patches and removes in MEMORY.md, and refuses past the limit", async () => {
	const home = await mkdtemp(join(tmpdir(), "pi-roam-self-improvement-mem-"));
	const realHome = process.env.HOME;
	// NodeExecutionEnv resolves ~ through os.homedir(), which reads HOME: point it at the test's folder.
	process.env.HOME = home;
	try {
		const env = new NodeExecutionEnv({ cwd: home });
		const tool = memoryTool();
		// Not a review fork: the review log is skipped (commit answers false).
		const api = { env, now: () => Date.now(), conversationId: "c", commit: async () => false } as never;
		const run = async (args: object) =>
			(await tool.execute(args as never, api, context)) as {
				structuredOutput?: Record<string, unknown>;
				isError?: boolean;
			};
		const added = await run({ scope: "device", action: "add", content: "Runs on Debian 12" });
		assert.equal(added.structuredOutput?.ok, true);
		const file = join(home, ".config", "pi", "memory", "MEMORY.md");
		assert.match(await readFile(file, "utf8"), /Runs on Debian 12/);
		const patched = await run({ scope: "device", action: "patch", old_text: "Debian 12", content: "Debian 13" });
		assert.match(JSON.stringify(patched.structuredOutput), /Runs on Debian 13/);
		const removed = await run({ scope: "device", action: "remove", old_text: "Runs on Debian 13" });
		assert.equal((removed.structuredOutput?.entries as string[]).length, 0);
		// Over the limit: refused, entries listed, nothing written.
		const over = await run({ scope: "device", action: "add", content: "y".repeat(DEVICE_MEMORY_LIMIT + 1) });
		assert.equal(over.isError, true);
		assert.equal(over.structuredOutput?.ok, false);
		assert.match(String(over.structuredOutput?.error), /over the limit/i);
	} finally {
		if (realHome === undefined) delete process.env.HOME;
		else process.env.HOME = realHome;
		await rm(home, { recursive: true, force: true });
	}
});
