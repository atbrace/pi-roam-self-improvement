// The `skill_manage` tool: the agent's own skills, as SKILL.md files in the session folder's `.pi/skills/<name>/`
// (the project skills folder the prompt plugin lists with the person's own skills). It acts on the conversation's
// environment (`api.env`), never on a thing. Three actions:
//   create: a new skill (name, description, body), refused when the folder exists already;
//   patch:  replace `old` text with `new` text in an existing skill's SKILL.md (old must occur exactly once);
//   delete: remove a skill's folder (only skills this file writes: a folder without SKILL.md is refused, and so is
//           anything whose path would leave `.pi/skills`).
// A skill lives in the project folder of the session: `<cwd>/.pi/skills/<name>/SKILL.md`. Only names matching
// SKILL_NAME_PATTERN are accepted (kebab case: no path separators, no dots).

import { type Context, described, invalid, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv, ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { SKILL_NAME_PATTERN, SKILL_TOOL } from "./contract.ts";
import { noteReviewActions } from "./review-notice.ts";
import { emptySidecar, readSidecar, type Sidecar, writeSidecar } from "./sidecar.ts";
import { skillFile, skillText } from "./skill-file.ts";

/** What `skill_manage` answers: what it did, and the file's path. */
const Output = obj({
	action: described(str(), "What was done: created, patched or deleted"),
	name: str(),
	path: str(),
});

/** The skill's name: its folder under `.pi/skills`. */
const Name = described(
	str({ min: 1, max: 64, pattern: SKILL_NAME_PATTERN }),
	"The skill's name: kebab case, starting with a letter (it is the folder's name under .pi/skills)",
);

/** `skill_manage`'s arguments. */
const Args = obj({
	action: described(str(), "create, patch or delete"),
	name: Name,
	description: opt(
		described(str({ min: 1, max: 500 }), "create: one line saying when to use the skill (frontmatter 'description')"),
	),
	body: opt(described(str({ min: 1 }), "create: the skill's Markdown body (the instructions)")),
	old: opt(described(str({ min: 1 }), "patch: the exact text to replace (it must occur once in the file)")),
	new: opt(described(str(), "patch: the text to put in its place")),
});

/** A skill's name, as `SKILL_NAME_PATTERN` allows (checked at the call too). */
const NAME = new RegExp(SKILL_NAME_PATTERN);

/** The skills folder of `env`'s working folder: `<cwd>/.pi/skills`. */
export async function skillsFolder(env: ExecutionEnv, context: Context): Promise<string> {
	const joined = await env.joinPath([env.cwd, ".pi", "skills"], context);
	if (!joined.ok)
		throw invalid("args", `pi-roam-self-improvement: no skills folder on this machine: ${joined.error.message}`);
	return joined.value;
}

/** `skill_manage`: see the file's head. */
export function skillManageTool() {
	return defineTool({
		name: SKILL_TOOL,
		direct: true,
		description:
			"Writes, changes or removes a skill of your own: a SKILL.md file in this session folder's " +
			".pi/skills/<name>/ that lists with the person's skills from your next request on. Actions:\n" +
			"create { name, description, body }: a new skill; description is the one line that says when to use it, " +
			"body the instructions (steps, pitfalls, how to check it worked);\n" +
			"patch { name, old, new }: replace old (which must occur exactly once) with new in the skill's SKILL.md;\n" +
			"delete { name }: remove the skill.\n" +
			"Only for what will help again: a procedure you worked out, a pitfall you hit, a command that fixed " +
			"something. Not for one-off answers or facts about this conversation.",
		parameters: Args,
		structuredOutputSchema: Output,
		execute: async (args, api, context) => {
			const env = api.env;
			if (env === undefined)
				throw invalid("args", "pi-roam-self-improvement: this conversation has no environment to write a skill in");
			const { action, name } = args as Static<typeof Args>;
			// Checked here too, not only by the arguments' schema: a name is a folder under .pi/skills, never a path.
			if (!NAME.test(name))
				throw invalid(
					"args",
					`pi-roam-self-improvement: bad skill name ${name}: kebab case, starting with a letter`,
				);
			const folder = await skillsFolder(env, context);
			const dir = await env.joinPath([folder, name], context);
			if (!dir.ok) throw invalid("args", `pi-roam-self-improvement: bad name ${name}: ${dir.error.message}`);
			const skillFolder = dir.value;
			const skillPath = await env.joinPath([skillFolder, "SKILL.md"], context);
			if (!skillPath.ok) throw invalid("args", `pi-roam-self-improvement: bad path: ${skillPath.error.message}`);
			const file = skillPath.value;
			if (action === "create")
				return create(env, folder, name, skillFolder, file, args as Static<typeof Args>, api, context, api.now());
			if (action === "patch")
				return patch(env, folder, name, file, args as Static<typeof Args>, api, context, api.now());
			if (action === "delete") return remove(env, folder, name, skillFolder, file, api, context);
			throw invalid("args", `pi-roam-self-improvement: action must be create, patch or delete, got ${action}`);
		},
	});
}

/** `create`: writes a new skill file and records it as the agent's own (the curator's only to age). */
async function create(
	env: ExecutionEnv,
	folder: string,
	name: string,
	skillFolder: string,
	file: string,
	args: Static<typeof Args>,
	api: ToolExecutionApi,
	context: Context,
	now: number,
) {
	const { description, body } = args;
	if (description === undefined || body === undefined)
		throw invalid("args", "pi-roam-self-improvement: create needs description and body");
	const exists = await env.exists(file, context);
	if (exists.ok && exists.value)
		throw invalid(
			"args",
			`pi-roam-self-improvement: the skill ${name} exists already: patch it instead of creating it`,
		);
	const made = await env.createDir(skillFolder, { recursive: true }, context);
	if (!made.ok)
		throw invalid("args", `pi-roam-self-improvement: could not make ${skillFolder}: ${made.error.message}`);
	const written = await env.writeFile(file, skillText(name, description, body), context);
	if (!written.ok)
		throw invalid("args", `pi-roam-self-improvement: could not write ${file}: ${written.error.message}`);
	await record(env, folder, context, (sidecar) => {
		sidecar.skills[name] = { createdBy: "agent", state: "active", createdAt: now, lastActivityAt: now };
	});
	await noteReviewActions(api, [{ kind: "skill", action: "created", name }], context);
	return answered({ action: "created", name, path: file });
}

/** `patch`: replaces `old` (exactly once) with `new` in the skill's SKILL.md; refreshes its activity clock. */
async function patch(
	env: ExecutionEnv,
	folder: string,
	name: string,
	file: string,
	args: Static<typeof Args>,
	api: ToolExecutionApi,
	context: Context,
	now: number,
) {
	const { old, new: replacement } = args;
	if (old === undefined) throw invalid("args", "pi-roam-self-improvement: patch needs old (the text to replace)");
	if (replacement === undefined)
		throw invalid("args", "pi-roam-self-improvement: patch needs new (the replacement text)");
	const read = await env.readTextFile(file, context);
	if (!read.ok)
		throw invalid("args", `pi-roam-self-improvement: no skill ${name} here (${read.error.code}); create it first`);
	const text = read.value;
	const first = text.indexOf(old);
	if (first === -1) throw invalid("args", `pi-roam-self-improvement: old text not found in ${name}'s SKILL.md`);
	if (text.indexOf(old, first + 1) !== -1)
		throw invalid(
			"args",
			`pi-roam-self-improvement: old text occurs more than once in ${name}'s SKILL.md: give a longer piece`,
		);
	const next = text.slice(0, first) + replacement + text.slice(first + old.length);
	const parsed = skillFile(next);
	if (parsed.description === undefined)
		throw invalid("args", `pi-roam-self-improvement: the patch would leave ${name} without a description: refused`);
	const written = await env.writeFile(file, next, context);
	if (!written.ok)
		throw invalid("args", `pi-roam-self-improvement: could not write ${file}: ${written.error.message}`);
	await record(env, folder, context, (sidecar) => {
		const existing = sidecar.skills[name];
		// Only the agent's own skills are the curator's; a hand-written one stays out of the record.
		if (existing !== undefined) existing.lastActivityAt = now;
	});
	await noteReviewActions(api, [{ kind: "skill", action: "patched", name }], context);
	return answered({ action: "patched", name, path: file });
}

/** `delete`: removes a skill's folder if it holds a SKILL.md; refused for a pinned skill. */
async function remove(
	env: ExecutionEnv,
	folder: string,
	name: string,
	skillFolder: string,
	file: string,
	api: ToolExecutionApi,
	context: Context,
) {
	const read = await env.readTextFile(file, context);
	if (!read.ok)
		throw invalid("args", `pi-roam-self-improvement: no skill ${name} here (${read.error.code}); nothing to delete`);
	const sidecar = await readSidecar(env, folder, context);
	if (sidecar.kind === "ok" && sidecar.value.skills[name]?.pinned === true)
		throw invalid(
			"args",
			`pi-roam-self-improvement: ${name} is pinned: ask the person to unpin it before deleting it`,
		);
	const removed = await env.remove(skillFolder, { recursive: true, force: false }, context);
	if (!removed.ok)
		throw invalid("args", `pi-roam-self-improvement: could not remove ${skillFolder}: ${removed.error.message}`);
	await record(env, folder, context, (sidecar) => {
		delete sidecar.skills[name];
	});
	await noteReviewActions(api, [{ kind: "skill", action: "deleted", name }], context);
	return answered({ action: "deleted", name, path: skillFolder });
}

/** Applies `change` to the skills folder's sidecar, when it reads cleanly (absent: starts one; damaged: untouched). */
async function record(
	env: ExecutionEnv,
	folder: string,
	context: Context,
	change: (sidecar: Sidecar) => void,
): Promise<void> {
	const read = await readSidecar(env, folder, context);
	if (read.kind === "damaged") return;
	const sidecar = read.kind === "ok" ? read.value : emptySidecar();
	change(sidecar);
	await writeSidecar(env, folder, sidecar, context);
}
