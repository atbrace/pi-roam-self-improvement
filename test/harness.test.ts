// The self-improvement plugin with an agent on a faux model (`testHarness`): the skill_manage tool is offered to the
// model and the agent_skills section is in the prompt. (The tool's writes against a real filesystem are in
// skill-manage.test.ts; the harness's session works nowhere, so the tool refuses for want of an environment.)
import assert from "node:assert/strict";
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
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("offers skill_manage and puts the agent_skills section in the prompt", async () => {
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("skill_manage", { action: "create", name: "deploy-checks", description: "d", body: "b" })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Remember how to deploy.", context)).status, "done");
	const prompt = [...h.sections().values()].join("\n");
	assert.match(prompt, /skill_manage/);
	assert.match(prompt, /<agent_skills>/);
	// The tool was offered (it ran and refused only for want of an environment, not as an unknown tool).
	assert.equal(h.results()[0]?.tool, "skill_manage");
	assert.match(h.results()[0]!.text, /no environment/);
});

it("writes the workspace memory thing with the memory tool and shows it in the memory section", async () => {
	h.respond([
		fauxAssistantMessage([fauxToolCall("memory", { action: "add", content: "workspace uses pnpm" })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("note this", context)).status, "done");
	const said = h.results().find((result) => result.tool === "memory");
	assert.ok(said !== undefined, "the memory tool ran");
	assert.match(said.text, /"ok":true/);
	assert.match(said.text, /"scope":"workspace"/);
	// The workspace's memory thing was made in the workspace; the next request's section shows its entries.
	h.respond([fauxAssistantMessage([fauxText("ok")])]);
	assert.equal((await h.ask("what do you know?", context)).status, "done");
	const prompt = [...h.sections().values()].join("\n");
	assert.match(prompt, /WORKSPACE MEMORY/);
	assert.match(prompt, /workspace uses pnpm/);
});
