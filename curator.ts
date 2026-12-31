// The curator's pass: ages the skills `skill_manage` created in a skills folder.
// The record is the folder's `.curator.json` (`sidecar.ts`): only `createdBy: "agent"` skills are touched; pinned ones
// and archived ones are skipped; an absent record means nothing to age and a damaged one is left alone. A skill
// untouched for more than `staleDays` becomes `stale`; untouched for more than `archiveDays` it is moved to
// `.archive/<name>-<now>` (recoverable: never deleted). A record whose SKILL.md is gone is dropped. Activity is the
// newer of the record's `lastActivityAt` and the file's mtime (a person's edit counts as use).

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { readSidecar, writeSidecar } from "./sidecar.ts";

/** One day in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** What a pass did. */
export type CurateResult = {
	readonly stale: number;
	readonly archived: number;
	readonly active: number;
	readonly dropped: number;
};

/** Ages the skills in `folder` as of `now` (see the file's head). */
export async function curateSkills(
	env: ExecutionEnv,
	folder: string,
	staleDays: number,
	archiveDays: number,
	now: number,
	context: Context,
): Promise<CurateResult> {
	const result = { stale: 0, archived: 0, active: 0, dropped: 0 };
	const read = await readSidecar(env, folder, context);
	if (read.kind !== "ok") return result;
	const sidecar = read.value;
	let changed = false;
	for (const [name, record] of Object.entries(sidecar.skills)) {
		if (record.pinned === true || record.state === "archived") continue;
		const skillFile = await env.joinPath([folder, name, "SKILL.md"], context);
		if (!skillFile.ok) continue;
		const info = await env.fileInfo(skillFile.value, context);
		if (!info.ok) {
			if (info.error.code === "not_found") {
				delete sidecar.skills[name];
				result.dropped += 1;
				changed = true;
			}
			continue;
		}
		const anchor = Math.max(record.lastActivityAt ?? 0, info.value.mtimeMs);
		const age = now - anchor;
		if (age <= staleDays * DAY) {
			if (record.state === "stale") {
				record.state = "active";
				result.active += 1;
				changed = true;
			}
			continue;
		}
		if (age > archiveDays * DAY) {
			const archiveDir = await env.joinPath([folder, ".archive"], context);
			if (!archiveDir.ok) continue;
			const made = await env.createDir(archiveDir.value, { recursive: true }, context);
			if (!made.ok) continue;
			const destination = await env.joinPath([archiveDir.value, `${name}-${now}`], context);
			if (!destination.ok) continue;
			const source = await env.joinPath([folder, name], context);
			if (!source.ok) continue;
			const moved = await env.renameFile(source.value, destination.value, context);
			if (!moved.ok) continue;
			record.state = "archived";
			record.archivedAt = now;
			result.archived += 1;
			changed = true;
			continue;
		}
		if (record.state !== "stale") {
			record.state = "stale";
			result.stale += 1;
			changed = true;
		}
	}
	if (changed) await writeSidecar(env, folder, sidecar, context);
	return result;
}
