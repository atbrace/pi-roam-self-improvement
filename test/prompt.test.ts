// The memory section's render: with no workspace memory thing held, it reads the device memory file (MEMORY.md) in the
// prompt's environment (a real NodeExecutionEnv over a temp HOME), renders its block, and freezes the text per
// conversation. The harness offering the memory tool is checked too: the codemode section names tools.memory() and
// tools.skill_manage() (testHarness, no location).
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, NodeExecutionEnv, type PromptInput } from "@earendil-works/pi-roam/v1/worker";
import { memorySection } from "../memory-section.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let home: string;
let realHome: string | undefined;
beforeEach(async () => {
	home = await mkdtemp(join(tmpdir(), "pi-roam-self-improvement-home-"));
	realHome = process.env.HOME;
	process.env.HOME = home;
});
afterEach(async () => {
	if (realHome === undefined) delete process.env.HOME;
	else process.env.HOME = realHome;
	await rm(home, { recursive: true, force: true });
});

it("renders the device MEMORY.md block, then keeps the first text for the conversation", async () => {
	await mkdir(join(home, ".config", "pi", "memory"), { recursive: true });
	const memFile = join(home, ".config", "pi", "memory", "MEMORY.md");
	await writeFile(memFile, "Runs on Debian 12\n§\nUses npm workspaces\n");
	const env = new NodeExecutionEnv({ cwd: home });
	const section = memorySection();
	const input = { conversationId: 1 as never, env } as unknown as PromptInput;
	const first = await section.render(input, context);
	assert.ok(first !== undefined);
	assert.match(first, /DEVICE MEMORY \(notes about this machine\)/);
	assert.match(first, /Runs on Debian 12\n§\nUses npm workspaces/);
	// Frozen: a later write does not change what the conversation's prompt renders.
	await writeFile(memFile, "Changed later\n");
	const second = await section.render(input, context);
	assert.equal(second, first);
	// Another conversation reads afresh.
	const other = await section.render({ conversationId: 2 as never, env } as unknown as PromptInput, context);
	assert.match(other ?? "", /Changed later/);
	// No environment, nothing shown.
	assert.equal(
		await section.render({ conversationId: 3 as never, env: undefined } as unknown as PromptInput, context),
		undefined,
	);
});

it("offers the memory and skill_manage tools in the harness's codemode section", async () => {
	const t: TestServer = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	let h: TestHarness | undefined;
	try {
		h = await testHarness(t, { plugins: [ROOT] }, context);
		h.respond([fauxAssistantMessage([fauxText("ok")])]);
		assert.equal((await h.ask("hi", context)).status, "done");
		const prompt = [...h.sections().values()].join("\n");
		assert.match(prompt, /tools\.memory\(\)/);
		assert.match(prompt, /tools\.skill_manage\(\)/);
	} finally {
		try {
			await h?.close(context);
		} finally {
			await t.close(context);
		}
	}
});
