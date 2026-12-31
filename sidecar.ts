// The curator's record of the agent's own skills, kept beside them in the skills folder as `.curator.json` (the prompt
// plugin's discovery skips dotted names):
//   createdBy: "agent" for skills `skill_manage` created (only those the curator may touch: hand-written skills are
//              never curated);
//   pinned:    never auto-transitioned, and `skill_manage` delete refuses it;
//   state:     "active" | "stale" | "archived";
//   createdAt, lastActivityAt, archivedAt: epoch milliseconds.
// A damaged file is not rewritten: the curator then leaves every skill alone (it cannot tell which are pinned).

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** The sidecar's file name in the skills folder. */
export const SIDECAR_FILE = ".curator.json";

/** One skill's record. */
export type SkillRecord = {
	createdBy: "agent";
	pinned?: boolean;
	state?: "active" | "stale" | "archived";
	createdAt?: number;
	lastActivityAt?: number;
	archivedAt?: number;
};

/** The sidecar's shape. */
export type Sidecar = { version: number; skills: Record<string, SkillRecord> };

/** The sidecar's path in `folder` (the skills folder). */
export async function sidecarPath(env: ExecutionEnv, folder: string, context: Context): Promise<string | undefined> {
	const joined = await env.joinPath([folder, SIDECAR_FILE], context);
	return joined.ok ? joined.value : undefined;
}

/** What reading the sidecar came to: its value, its absence, or damage (never rewritten then). */
export type SidecarRead =
	| { readonly kind: "ok"; readonly value: Sidecar }
	| { readonly kind: "absent" }
	| { readonly kind: "damaged"; readonly why: string };

/** Reads the sidecar of `folder`; absence is an empty record, damage is reported as such. */
export async function readSidecar(env: ExecutionEnv, folder: string, context: Context): Promise<SidecarRead> {
	const path = await sidecarPath(env, folder, context);
	if (path === undefined) return { kind: "absent" };
	const read = await env.readTextFile(path, context);
	if (!read.ok)
		return read.error.code === "not_found" ? { kind: "absent" } : { kind: "damaged", why: read.error.code };
	let parsed: unknown;
	try {
		parsed = JSON.parse(read.value);
	} catch (error) {
		return { kind: "damaged", why: String(error) };
	}
	const sidecar = asSidecar(parsed);
	return sidecar === undefined
		? { kind: "damaged", why: "not a { version, skills } object" }
		: { kind: "ok", value: sidecar };
}

/** Writes `sidecar` to `folder`'s sidecar file; the failure's message when it can't. */
export async function writeSidecar(
	env: ExecutionEnv,
	folder: string,
	sidecar: Sidecar,
	context: Context,
): Promise<string | undefined> {
	const path = await sidecarPath(env, folder, context);
	if (path === undefined) return "the skills folder can't be joined";
	const made = await env.createDir(folder, { recursive: true }, context);
	if (!made.ok) return made.error.message;
	const written = await env.writeFile(path, `${JSON.stringify(sidecar, null, 2)}\n`, context);
	return written.ok ? undefined : written.error.message;
}

/** `value` as a sidecar, or `undefined` when it is not one. */
function asSidecar(value: unknown): Sidecar | undefined {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
	const record = value as { version?: unknown; skills?: unknown };
	if (typeof record.version !== "number") return undefined;
	if (record.skills === null || typeof record.skills !== "object" || Array.isArray(record.skills)) return undefined;
	const skills: Record<string, SkillRecord> = {};
	for (const [name, entry] of Object.entries(record.skills as Record<string, unknown>)) {
		if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
		const skill = entry as Record<string, unknown>;
		if (skill.createdBy !== "agent") continue;
		skills[name] = {
			createdBy: "agent",
			...(skill.pinned === true ? { pinned: true } : {}),
			...(skill.state === "stale" || skill.state === "archived" ? { state: skill.state } : {}),
			...(typeof skill.createdAt === "number" ? { createdAt: skill.createdAt } : {}),
			...(typeof skill.lastActivityAt === "number" ? { lastActivityAt: skill.lastActivityAt } : {}),
			...(typeof skill.archivedAt === "number" ? { archivedAt: skill.archivedAt } : {}),
		};
	}
	return { version: record.version, skills };
}

/** An empty sidecar. */
export function emptySidecar(): Sidecar {
	return { version: 1, skills: {} };
}
