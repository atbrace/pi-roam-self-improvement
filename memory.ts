// The device memory (this machine's notes): a small file of entries separated by a line holding §, in the machine's
// home at .config/pi/memory/MEMORY.md (1,375 chars): facts true of this machine alone (missing tools, where binaries
// live). The workspace memory is a Thing instead (contract.ts, SelfImprovementMemoryKind). The entry operations here
// are pure and shared: the server applies them to the workspace memory thing, the tool to the device file.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** The line between two entries (a section sign on a line of its own). */
export const SEPARATOR = "\n§\n";

/** The file's entries, trimmed, empties dropped. */
export function entriesOf(text: string): string[] {
	return text
		.replace(/\r\n?/g, "\n")
		.split(/^\s*§\s*$/m)
		.map((entry) => entry.trim())
		.filter((entry) => entry !== "");
}

/** The file's text for `entries`. */
export function formatEntries(entries: readonly string[]): string {
	return entries.length === 0 ? "" : `${entries.join(SEPARATOR)}\n`;
}

/** How full a store is: characters (the text as written, separators included) against `limit`, percent rounded down. */
export function usageOf(entries: readonly string[], limit: number): { chars: number; limit: number; percent: number } {
	// As stored, without the trailing newline of the file.
	const chars = entries.length === 0 ? 0 : entries.join(SEPARATOR).length;
	return { chars, limit, percent: Math.min(100, Math.floor((chars / limit) * 100)) };
}

/** The device memory file's path in the machine's home: ~/.config/pi/memory/MEMORY.md. */
export async function memoryPath(env: ExecutionEnv, context: Context): Promise<string | undefined> {
	const resolved = await env.absolutePath("~/.config/pi/memory/MEMORY.md", context);
	return resolved.ok ? resolved.value : undefined;
}

/** The device memory's entries as its file holds them ([] when the file is absent or the env has no home). */
export async function readMemory(env: ExecutionEnv, context: Context): Promise<string[]> {
	const path = await memoryPath(env, context);
	if (path === undefined) return [];
	const read = await env.readTextFile(path, context);
	return read.ok ? entriesOf(read.value) : [];
}

/** Writes `entries` to the device memory file, making the folder as needed; the failure's message when it can't. */
export async function writeMemory(
	env: ExecutionEnv,
	entries: readonly string[],
	context: Context,
): Promise<string | undefined> {
	const path = await memoryPath(env, context);
	if (path === undefined) return "this machine's home can't be resolved";
	const slash = path.lastIndexOf("/");
	const dir = slash > 0 ? path.slice(0, slash) : path;
	const made = await env.createDir(dir, { recursive: true }, context);
	if (!made.ok) return made.error.message;
	const written = await env.writeFile(path, formatEntries(entries), context);
	return written.ok ? undefined : written.error.message;
}

/** One change of a memory store: add an entry, patch a span of one, or remove one. */
export type MemoryOp = {
	readonly action: "add" | "patch" | "remove";
	readonly old_text?: string;
	readonly content?: string;
};

/** What one operation came to: the entries after it, whether anything changed, or why it was refused. */
export type MemoryChange =
	| { readonly ok: true; readonly entries: string[]; readonly changed: boolean; readonly note?: string }
	| { readonly ok: false; readonly error: string };

/**
 * `entries` with `op` applied (see the file's head: exact whole-entry matches win, else a unique substring of one
 * entry).
 */
export function applyMemoryOp(entries: readonly string[], op: MemoryOp): MemoryChange {
	if (op.action === "add") {
		const content = (op.content ?? "").trim();
		if (content === "") return { ok: false, error: "add needs content (the entry's text)" };
		if (entries.includes(content))
			return { ok: true, entries: [...entries], changed: false, note: "already saved: no duplicate added" };
		return { ok: true, entries: [...entries, content], changed: true };
	}
	if (op.action !== "patch" && op.action !== "remove")
		return { ok: false, error: `unknown action "${String(op.action)}": use add, patch or remove` };
	const old = op.old_text ?? "";
	if (old.trim() === "")
		return { ok: false, error: `${op.action} needs old_text: a piece of the entry that occurs once` };
	// An exact whole-entry match wins over substrings.
	let index = entries.indexOf(old);
	if (index === -1) {
		const hits = entries.flatMap((entry, i) => (entry.includes(old) ? [i] : []));
		if (hits.length === 0) return { ok: false, error: `no entry contains "${old}"` };
		if (hits.length > 1)
			return {
				ok: false,
				error: `"${old}" matches ${hits.length} entries: give a longer piece that identifies exactly one`,
			};
		index = hits[0]!;
	}
	if (op.action === "remove") {
		const next = entries.filter((_, i) => i !== index);
		return { ok: true, entries: next, changed: true };
	}
	const content = op.content;
	if (content === undefined) return { ok: false, error: "patch needs content: the text to put in its place" };
	const entry = entries[index]!;
	const first = entry.indexOf(old);
	if (entry.indexOf(old, first + old.length) !== -1)
		return { ok: false, error: `"${old}" occurs more than once in that entry: give a longer piece` };
	const next = entry.slice(0, first) + content + entry.slice(first + old.length);
	const out = [...entries];
	if (next.trim() === "") out.splice(index, 1);
	else out[index] = next.trim();
	return { ok: true, entries: out, changed: true };
}

/** The refusal when `entries` exceed `limit`: what to free, and the entries to free it from. */
export function overflowMessage(entries: readonly string[], limit: number): string | undefined {
	const { chars } = usageOf(entries, limit);
	if (chars <= limit) return undefined;
	const listing = entries.map((entry) => `- ${entry}`).join("\n");
	return (
		`Over the limit: ${chars}/${limit} chars, ${chars - limit} too many. Retry as ONE operations batch that ` +
		"removes or shortens (patch) entries below to free enough space AND makes the change — the limit is checked " +
		`on the batch's final result. Current entries:\n${listing}`
	);
}
