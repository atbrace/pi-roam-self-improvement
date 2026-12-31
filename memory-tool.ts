// The memory tool: the agent's persistent notes, in two scopes:
//   workspace: the workspace's memory thing (contract.ts, SelfImprovementMemoryKind), shared by everyone working there.
//              Its id comes from the server's memory-for remote (ensure, made on first ask); the thing is edited with
//              its `edit` method (add/patch/remove in one batch against the limit, refused with the entries listed
//              when over it).
//   device:    this machine's memory file (memory.ts), read and written through the conversation's environment.
// Both answer the same shape; the review notice records what changed (`noteReviewActions`).

import {
	arr,
	bool,
	type Context,
	described,
	invalid,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { chord, type ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DEVICE_MEMORY_LIMIT,
	MEMORY_TOOL,
	MemoryFor,
	type MemoryOpInput,
	MemoryScope,
	type ReviewAction,
	SelfImprovementMemoryKind,
	WORKSPACE_MEMORY_LIMIT,
} from "./contract.ts";
import { applyMemoryOp, type MemoryOp, overflowMessage, readMemory, usageOf, writeMemory } from "./memory.ts";
import { memoryScope } from "./memory-scope.ts";
import { noteReviewActions } from "./review-notice.ts";

/** One operation of a batch (or the single operation, its fields beside it). */
const Operation = obj({
	action: described(oneOf("add", "patch", "remove"), "add an entry, patch a span in one, or remove one"),
	content: opt(described(str(), "add: the entry's text; patch: the text to put in place of old_text")),
	old_text: opt(
		described(str(), "patch/remove: a piece of the entry, unique among the entries (an exact whole entry wins)"),
	),
});

/** The tool's arguments: a scope, then a single action (with content, old_text) or an operations batch. */
const Args = obj({
	scope: opt(
		described(
			MemoryScope,
			"workspace (left out): this workspace's memory thing, shared here; device: facts about this machine alone",
		),
	),
	action: opt(described(oneOf("add", "patch", "remove"), "a single operation: add, patch or remove")),
	content: opt(described(str(), "the single add's text, or the patch's replacement")),
	old_text: opt(described(str(), "the single patch's or remove's piece of the entry")),
	operations: opt(described(arr(Operation), "a batch of operations, applied in order and checked as one")),
});

/** What the memory tool answers: success or refusal, with the store's entries and usage after (or as they are). */
const Output = obj({
	ok: bool(),
	scope: MemoryScope,
	changed: opt(bool()),
	entries: arr(str()),
	usage: str(),
	note: opt(str()),
	error: opt(str()),
});

/** The tool's description. */
const DESCRIPTION = [
	"Your persistent memory across sessions, in two scopes (each fact goes to ONE).",
	"scope 'workspace' (the default): the notes of the workspace you work in, shared with everyone who works there,",
	`${WORKSPACE_MEMORY_LIMIT} chars: conventions, paths and lessons of this workspace.`,
	`scope 'device': facts about this machine alone, ${DEVICE_MEMORY_LIMIT} chars: tools that are missing,`,
	"where binaries live.",
	"Actions: add (content), patch (old_text: a piece unique among entries; content: its replacement),",
	"remove (old_text).",
	"Several changes in one call: operations ([{action, content, old_text}]), checked together against the limit.",
	"Save only facts grounded in this conversation. When over the limit, the refusal lists the entries: free room",
	"and retry in one batch.",
].join(" ");

/** `memory`: see the file's head. */
export function memoryTool() {
	return defineTool({
		name: MEMORY_TOOL,
		direct: true,
		description: DESCRIPTION,
		parameters: Args,
		structuredOutputSchema: Output,
		execute: async (args, api, context) => {
			const parsed = args as Static<typeof Args>;
			const scope: MemoryScope = parsed.scope ?? "workspace";
			const ops = operationsOf(parsed);
			if (ops === undefined) return refuse(scope, [], "give action (add, patch or remove) or operations");
			if (scope === "device") return editDevice(scope, ops, api, context);
			return editWorkspace(scope, ops, api, context);
		},
	});
}

/** The workspace scope: the memory thing's `edit` method, through the memory-for remote and the call scope's chord. */
async function editWorkspace(scope: MemoryScope, ops: readonly MemoryOp[], api: unknown, context: Context) {
	const workspace = memoryScope();
	if (workspace === undefined)
		throw invalid("args", "pi-roam-self-improvement: this session's workspace is not known yet");
	const edited = await chord(async (ctx) => {
		const asked = await ctx.get(MemoryFor, { workspace });
		const { memory } = await asked.ensure({}, ctx);
		const ref = await getThingWith(SelfImprovementMemoryKind, memory, "write", ctx);
		return await ref.edit({ ops: [...ops] }, ctx);
	}, context);
	if (!edited.ok) return refuse(scope, edited.entries, edited.error ?? "the edit was refused");
	const actions = edited.applied.map((op) => memoryAction(scope, op));
	await noteReviewActions(api as never, actions, context);
	return accepted(scope, edited.entries, WORKSPACE_MEMORY_LIMIT, edited.changed, edited.note);
}

/** The device scope: this machine's memory file (`memory.ts`), through the conversation's environment. */
async function editDevice(
	scope: MemoryScope,
	ops: readonly MemoryOp[],
	api: { readonly env?: ExecutionEnv },
	context: Context,
) {
	const env = api.env;
	if (env === undefined)
		throw invalid(
			"args",
			"pi-roam-self-improvement: this conversation has no environment to read or write memory in",
		);
	const current = await readMemory(env, context);
	let entries = [...current];
	let changed = false;
	let note: string | undefined;
	const actions: ReviewAction[] = [];
	for (const op of ops) {
		const result = applyMemoryOp(entries, op);
		if (!result.ok) {
			const usage = usageOf(entries, DEVICE_MEMORY_LIMIT);
			return refused(scope, entries, usage, `${result.error} (entries below)`);
		}
		entries = result.entries;
		changed = changed || result.changed;
		if (result.changed) actions.push(memoryAction(scope, op));
		if (result.note !== undefined) note = result.note;
	}
	const overflow = overflowMessage(entries, DEVICE_MEMORY_LIMIT);
	if (overflow !== undefined) {
		const usage = usageOf(current, DEVICE_MEMORY_LIMIT);
		return refused(scope, current, usage, overflow);
	}
	if (changed) {
		const failure = await writeMemory(env, entries, context);
		if (failure !== undefined) return refuse(scope, current, `could not write memory: ${failure}`);
		await noteReviewActions(api as never, actions, context);
	}
	return accepted(scope, entries, DEVICE_MEMORY_LIMIT, changed, note);
}

/** A changed entry part as one line for the notice's preview: spaces collapsed, cut at 80 characters. */
function clip(text: string): string {
	const one = text.replace(/\s+/g, " ").trim();
	return one.length > 80 ? `${one.slice(0, 79)}…` : one;
}

/** One action the review notice shows, from an applied memory op. */
function memoryAction(scope: MemoryScope, op: MemoryOpInput): ReviewAction {
	const preview = clip(op.action === "remove" ? (op.old_text ?? "") : (op.content ?? op.old_text ?? ""));
	return { kind: "memory", scope, action: op.action, preview };
}

/** The single operation or the batch, as a list; undefined when the arguments give neither. */
function operationsOf(args: Static<typeof Args>): readonly MemoryOp[] | undefined {
	if (args.operations !== undefined) {
		if (args.action !== undefined || args.content !== undefined || args.old_text !== undefined)
			throw invalid("args", "pi-roam-self-improvement: give either operations or action/content/old_text, not both");
		if (args.operations.length === 0) return undefined;
		return args.operations.map((op) => ({
			action: op.action,
			...(op.old_text === undefined ? {} : { old_text: op.old_text }),
			...(op.content === undefined ? {} : { content: op.content }),
		}));
	}
	if (args.action === undefined) return undefined;
	return [
		{
			action: args.action,
			...(args.old_text === undefined ? {} : { old_text: args.old_text }),
			...(args.content === undefined ? {} : { content: args.content }),
		},
	];
}

/** A success: the entries after, their usage against the limit, whether anything changed. */
function accepted(
	scope: MemoryScope,
	entries: readonly string[],
	limit: number,
	changed: boolean,
	note: string | undefined,
) {
	const usage = usageOf(entries, limit);
	return answered({
		ok: true,
		scope,
		changed,
		entries: [...entries],
		usage: `${usage.chars}/${usage.limit} (${usage.percent}%)`,
		...(note === undefined ? {} : { note }),
	});
}

/** A refusal with the entries as they are (structured output ok: false). */
function refused(scope: MemoryScope, entries: readonly string[], usage: ReturnType<typeof usageOf>, error: string) {
	return refuse(scope, entries, error, usage);
}

function refuse(
	scope: MemoryScope,
	entries: readonly string[],
	error: string,
	usage = usageOf(entries, scope === "device" ? DEVICE_MEMORY_LIMIT : WORKSPACE_MEMORY_LIMIT),
) {
	const value = {
		ok: false,
		scope,
		entries: [...entries],
		usage: `${usage.chars}/${usage.limit} (${usage.percent}%)`,
		error,
	};
	return {
		isError: true as const,
		output: [{ type: "text" as const, text: JSON.stringify(value) }],
		structuredOutput: value,
	};
}
