// The self-improvement tools kind on the server: its settings value (switches off and review interval), changed by a
// Person at Editor (Edit); a Viewer reads them and can't change them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { DEFAULT_INTERVAL, SelfImprovementToolsKind } from "../contract.ts";
import { selfImprovementPlugin } from "../plugin.ts";
import skillsServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SelfImprovementToolsKind>;
beforeEach(async () => {
	k = await kindServer(
		{ name: selfImprovementPlugin.name, root: ROOT, server: skillsServer },
		SelfImprovementToolsKind,
		context,
	);
});
afterEach(() => k.close());

it("switches the review off and changes the interval for an Editor", async () => {
	const ann = await k.person("Ann");
	// Pi holds the seeded one; a session's own place gets one of its own (Override here).
	const place = await k.workspace(ids.session("s1"));
	const skills = await k.thingIn(place);
	await k.role(place, skills, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, place, skills, async (ref, ctx) => {
		await until(ref.interval!, (interval) => interval === DEFAULT_INTERVAL, within("default interval", ctx));
		await ref.configure!({ interval: 3 }, ctx);
		await ref.switchTool!({ tool: "review", on: false }, ctx);
		await until(ref.disabled!, (off) => off.includes("review"), within("review off", ctx));
		await until(ref.interval!, (interval) => interval === 3, within("interval 3", ctx));
	});
});

it("lets a Viewer read the switches, not change them", async () => {
	const ann = await k.person("Ann");
	const place = await k.workspace(ids.session("s1"));
	const skills = await k.thingIn(place);
	await k.role(place, skills, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, place, skills, async (ref, ctx) => {
		assert.equal(ref.configure, undefined);
		assert.equal(ref.switchTool, undefined);
		await until(ref.disabled!, (off) => off.length === 0, within("all switches on", ctx));
	});
});
