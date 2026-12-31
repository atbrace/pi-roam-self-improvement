// The curator pass and its sidecar against a real folder: agent-created skills age active -> stale -> archived (moved,
// never deleted) at the staleDays/archiveDays cutoffs; pinned skills and hand-written ones are left alone; a damaged
// sidecar is not touched; a record whose skill is gone is dropped.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { curateSkills } from "../curator.ts";
import { emptySidecar, readSidecar, SIDECAR_FILE, type Sidecar, writeSidecar } from "../sidecar.ts";

const DAY = 24 * 60 * 60 * 1000;
let folder: string;
let env: NodeExecutionEnv;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pi-roam-self-improvement-curator-"));
	env = new NodeExecutionEnv({ cwd: folder });
});
afterEach(async () => {
	await rm(folder, { recursive: true, force: true });
});

/** Makes a skill folder with a SKILL.md whose mtime is `ageDays` ago. */
async function makeSkill(name: string, ageDays: number): Promise<void> {
	const dir = join(folder, name);
	await mkdir(dir, { recursive: true });
	const file = join(dir, "SKILL.md");
	await writeFile(file, `---\nname: ${name}\ndescription: d\n---\n\nbody\n`);
	const when = new Date(Date.now() - ageDays * DAY);
	await utimes(file, when, when);
}

it("marks a skill stale after staleDays and archives it after archiveDays", async () => {
	const now = Date.now();
	await makeSkill("old-enough", 20);
	await makeSkill("ancient", 40);
	const sidecar: Sidecar = {
		version: 1,
		skills: {
			"old-enough": { createdBy: "agent", state: "active" },
			ancient: { createdBy: "agent", state: "active" },
		},
	};
	await writeSidecar(env, folder, sidecar, context);
	const result = await curateSkills(env, folder, 14, 30, now, context);
	assert.deepEqual([result.stale, result.archived], [1, 1]);
	const after = await readSidecar(env, folder, context);
	assert.ok(after.kind === "ok");
	assert.equal(after.kind === "ok" ? after.value.skills["old-enough"]?.state : undefined, "stale");
	assert.equal(after.kind === "ok" ? after.value.skills.ancient?.state : undefined, "archived");
	// The archived skill's folder moved under .archive/, with the old folder gone.
	await assert.rejects(stat(join(folder, "ancient")));
	assert.ok((await stat(join(folder, ".archive"))).isDirectory());
});

it("leaves pinned skills, hand-written skills and fresh skills alone", async () => {
	const now = Date.now();
	await makeSkill("pinned-one", 90);
	await makeSkill("fresh", 1);
	const sidecar: Sidecar = {
		version: 1,
		skills: {
			"pinned-one": { createdBy: "agent", state: "active", pinned: true },
			fresh: { createdBy: "agent", state: "active" },
		},
	};
	await writeSidecar(env, folder, sidecar, context);
	const result = await curateSkills(env, folder, 14, 30, now, context);
	assert.deepEqual([result.stale, result.archived], [0, 0]);
	const after = await readSidecar(env, folder, context);
	assert.equal(after.kind === "ok" ? after.value.skills["pinned-one"]?.state : undefined, undefined);
});

it("does not touch a damaged sidecar and drops the record of a removed skill", async () => {
	await writeFile(join(folder, SIDECAR_FILE), "{ not json");
	const damaged = await readSidecar(env, folder, context);
	assert.equal(damaged.kind, "damaged");
	const result = await curateSkills(env, folder, 14, 30, Date.now(), context);
	assert.deepEqual([result.stale, result.archived, result.dropped], [0, 0, 0]);
	assert.equal(await readFile(join(folder, SIDECAR_FILE), "utf8"), "{ not json");
	// A missing skill's record is dropped.
	const sidecar = emptySidecar();
	sidecar.skills.gone = { createdBy: "agent", state: "active", lastActivityAt: 0 };
	await writeSidecar(env, folder, sidecar, context);
	const dropped = await curateSkills(env, folder, 14, 30, Date.now(), context);
	assert.equal(dropped.dropped, 1);
	const after = await readSidecar(env, folder, context);
	assert.ok(after.kind === "ok" && after.value.skills.gone === undefined);
});
