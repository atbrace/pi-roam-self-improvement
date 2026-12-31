// The end-of-turn review through the harness (`testHarness`): the seeded self-improvement thing is in effect (review
// on, interval 5), so a run's afterRun hook asks for ReviewSkills; after the interval's answered runs it forks the
// conversation at the point before that run's first entry and prompts the fork to review what it learned.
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
import { type ConversationId, fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { REVIEW_PROMPT } from "../background.ts";
import { DEFAULT_INTERVAL, ReviewNotice } from "../contract.ts";
import { noteReviewActions, publishReviewNotice } from "../review-notice.ts";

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

it("counts turns and forks a review after the interval's runs", async () => {
	for (let i = 0; i < DEFAULT_INTERVAL; i++) {
		h.respond([fauxAssistantMessage([fauxText(`answer ${i}`)])]);
		assert.equal((await h.ask(`turn ${i}`, context)).status, "done");
	}
	const open = await h.harness(context);
	// The review fork is a child task's work: wait until the harness has committed it (the fork's own run cannot answer
	// here, and that is fine: the test checks the fork and its prompt).
	let fork: { conversation: string; prompt: string } | undefined;
	for (let i = 0; i < 100 && fork === undefined; i++) {
		fork = await open.durable.commit(async (tx) => {
			const convs = (await tx.scanConversations({}, 50)).items;
			const record = convs.find((c) => c.parent !== undefined);
			if (record === undefined) return undefined;
			// Newest first (the default): the fork inherits the parent's entries up to the fork point, then the prompt
			// joins.
			const entries = (await tx.scanEntries({ conversationId: record.id }, 10)).items;
			const prompt = entries.map((e) => JSON.stringify(e.model ?? "")).join("\n");
			return prompt.includes("Review what it learned") ? { conversation: String(record.id), prompt } : undefined;
		}, context);
		if (fork === undefined) await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.ok(fork !== undefined, "a review fork was made");
	assert.match(fork.prompt, /Review what it learned/);
	// The record inherits the conversation up to the point before the 5th run's first entry.
	const record = await open.durable.commit(
		(tx) => tx.scanConversations({}, 50).then((page) => page.items.find((c) => c.parent !== undefined)),
		context,
	);
	assert.ok(record?.parent !== undefined);
	assert.equal(record.owner !== undefined, true);
	assert.ok(REVIEW_PROMPT.startsWith("A run in this conversation just ended."));
	// The first answered run also made the curator task; it deferred its first pass and is asleep for the interval.
	const curator = await open.durable.commit(async (tx) => {
		const page = await tx.scanTasks({ kind: "pi-roam-self-improvement.curator" }, 5);
		return page.items.map((task) => ({ status: task.state.status, background: task.background }));
	}, context);
	assert.equal(curator.length, 1);
	assert.ok(curator[0]!.background);
	assert.ok(["sleeping", "running", "pending"].includes(curator[0]!.status));
});

it("publishes what the review changed as one notice in the parent conversation", async () => {
	for (let i = 0; i < DEFAULT_INTERVAL; i++) {
		h.respond([fauxAssistantMessage([fauxText(`answer ${i}`)])]);
		assert.equal((await h.ask(`turn ${i}`, context)).status, "done");
	}
	const open = await h.harness(context);
	let fork: { id: ConversationId; parent: ConversationId } | undefined;
	for (let i = 0; i < 100 && fork === undefined; i++) {
		fork = await open.durable.commit(async (tx) => {
			const record = (await tx.scanConversations({}, 50)).items.find((c) => c.parent !== undefined);
			return record === undefined ? undefined : { id: record.id, parent: record.parent!.conversationId };
		}, context);
		if (fork === undefined) await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.ok(fork !== undefined, "a review fork was made");
	const made = fork;
	const api = { conversationId: made.id, commit: (change: never, ctx: never) => open.durable.commit(change, ctx) };
	// The tools' notes reach the fork's log, and the publish copies them into the parent conversation as one entry.
	await noteReviewActions(
		api as never,
		[
			{ kind: "skill", action: "created", name: "demo" },
			{ kind: "memory", scope: "workspace", action: "add", preview: "prefers tea" },
		],
		context,
	);
	await open.durable.commit((tx) => publishReviewNotice(tx, made.id), context);
	const find = () =>
		open.durable.commit(async (tx) => {
			const items = (await tx.scanEntries({ conversationId: made.parent }, 200)).items;
			return items.filter((e) => e.kind === ReviewNotice.kind);
		}, context);
	const first = await find();
	assert.equal(first.length, 1);
	assert.deepEqual(first[0]!.data, {
		actions: [
			{ kind: "skill", action: "created", name: "demo" },
			{ kind: "memory", scope: "workspace", action: "add", preview: "prefers tea" },
		],
	});
	// The log was cleared: publishing again adds nothing.
	await open.durable.commit((tx) => publishReviewNotice(tx, made.id), context);
	assert.equal((await find()).length, 1);
	// A conversation a person talks in has no review log: the note is ignored there.
	const plain = { conversationId: made.parent, commit: api.commit };
	await noteReviewActions(plain as never, [{ kind: "skill", action: "deleted", name: "demo" }], context);
	assert.equal((await find()).length, 1);
});
