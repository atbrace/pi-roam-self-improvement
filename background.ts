// The two background passes for the agent's own learning, both behind the same always-installed extension and
// reading the session's in-effect switches at each use (`effect.ts`):
//
// The end-of-turn review (after a successful run): every `interval` answered runs of a top-level conversation, a task
// forks the conversation at the point before that run's first entry (owned by a hidden anchor) and prompts the fork to
// review what the run learned: memory facts (the `memory` tool) and skill updates (the `skill_manage` tool).
//
// The curator (every `curatorHours` hours): a background task made by the first answered run of the conversation. Its
// first pass waits one interval (a fresh library is never touched at once), then each pass ages the agent-created
// skills (`curator.ts`) and sleeps again.

import type { Context } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineDoc,
	defineExtension,
	defineTask,
	type EntryId,
	GenerationTask,
	hook,
	hookTask,
	type TaskRuntime,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { MEMORY_TOOL, SKILL_TOOL } from "./contract.ts";
import { curateSkills } from "./curator.ts";
import { inEffectOf } from "./effect.ts";
import { selfImprovementPlugin } from "./plugin.ts";
import { publishReviewNotice } from "./review-notice.ts";

/** How many answered runs since the last review, per conversation (a fork starts at 0: `fork: "initial"`). */
const TurnCountDoc = defineDoc<{ turns: number }>({
	kind: selfImprovementPlugin.id("turn-count"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ turns: 0 }),
	checkpointWhen: () => true,
});

/** Whether a conversation's curator task was made (a fork starts at false: its own). */
const CuratorDoc = defineDoc<{ started: boolean }>({
	kind: selfImprovementPlugin.id("curator-started"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ started: false }),
	checkpointWhen: () => true,
});

/** The anchor of a review fork: completes at once, staying `completing` while the fork it owns has work. */
export const Anchor = defineTask<null, { phase: "done" }, null>({
	name: selfImprovementPlugin.id("review-anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** What `ReviewSkills` is asked with: the answered run's first entry (`RunSummary.first`). */
export type ReviewInput = { readonly first: EntryId };

/** The prompt the review fork gets (a combined memory and skills review). */
export const REVIEW_PROMPT = [
	"A run in this conversation just ended. Review what it learned and update two things.",
	"",
	`**Memory** (the ${MEMORY_TOOL} tool; two scopes, and each fact goes to ONE of them):`,
	"  \u2022 workspace (the default): the workspace's shared memory — its conventions, paths and lessons.",
	"  \u2022 device: this machine alone — missing tools, where binaries live, quirks true of every workspace here.",
	"Save only facts GROUNDED in this conversation: a message or tool result you can point to. Never infer the " +
		"person's traits or preferences from tone or topic, and never turn a one-off request into a standing " +
		"preference unless they marked it general ('always', 'from now on', 'remember'). If unsure, leave it out.",
	"",
	`**Skills** (the ${SKILL_TOOL} tool): how to do a class of task for this person. Be active: most sessions ` +
		"produce at least one skill update, even small. Prefer the earliest that fits: patch a skill that was in play " +
		"and turned out wrong or incomplete; patch an existing class-level skill; create a new class-level skill " +
		"when nothing covers the class. A skill is the procedure and the pitfalls, with the commands that work — no " +
		"narrative of this session, no dates or ticket numbers, no duplicate of what the environment already teaches.",
	"",
	"Do NOT save as skills: environment-dependent failures (missing binaries, uninstalled packages), negative claims " +
		"about tools ('X is broken'), transient errors that resolved, one-off task narratives, or attempts that never " +
		"worked. If a tool failed for a setup reason, capture the fix.",
	"",
	"Act on whichever has real signal. If genuinely nothing stands out, say 'Nothing to save.' and stop.",
].join("\n");

/** The curator's checkpoint: one phase; a memo marks its first pass (deferred one interval). */
export type CurateState = { readonly phase: "curate" };

/** The memo that the curator's first pass was deferred. */
const DEFERRED = "deferred";

/** `now` plus `hours`, in milliseconds (at least one hour). */
function after(hours: number, now: number): number {
	return now + Math.max(1, hours) * 60 * 60 * 1000;
}

/** The review task and the hook of the always-installed extension (the curator task reads `inEffectOf` too). */
export function backgroundExtension(session: () => string) {
	const ReviewSkills = defineTask<ReviewInput, { phase: "review" }, null, object>({
		name: selfImprovementPlugin.id("review-skills"),
		version: 1,
		initial: () => ({ phase: "review" }),
		phases: {
			review: async (task, runtime, context) => {
				const effect = inEffectOf(session());
				const done = { status: "terminal", outcome: { status: "completed", result: null } } as const;
				if (!effect.review && !effect.curator) {
					return runtime.commit(() => done, context);
				}
				let fork: ConversationId | undefined;
				// The commit counts this turn. It always changes the count doc (a write, so durable progress, also
				// when the run only made the curator's first sight), and starts the curator task when new. It ends
				// the task itself when there is no fork to prompt; otherwise the task ends after the prompt.
				await runtime.commit(async (tx) => {
					fork = undefined;
					// Not a conversation of its own: either a review fork's own run answered (publish what it changed
					// as one notice in the conversation it reviewed), or another child's work (nothing to do).
					if (!(await topLevelIn(tx, runtime.conversationId))) {
						await publishReviewNotice(tx, runtime.conversationId);
						return done;
					}
					let wrote = false;
					if (effect.curator) {
						const started = await tx.doc(CuratorDoc, runtime.conversationId);
						if (!started.started) {
							started.started = true;
							await tx.createTask(Curate, null, {
								ownership: { kind: "conversation" },
								conversationId: runtime.conversationId,
								background: true,
							});
							wrote = true;
						}
					}
					const count = await tx.doc(TurnCountDoc, runtime.conversationId);
					count.turns += 1;
					wrote = true;
					if (effect.review && count.turns >= effect.interval) {
						const at = (
							await tx.scanEntries(
								{ conversationId: runtime.conversationId, maxEntryId: (task.input.first - 1) as EntryId },
								1,
							)
						).items[0]?.id;
						if (at !== undefined) {
							count.turns = 0;
							const anchor = await tx.createTask(Anchor, null, {
								ownership: { kind: "conversation" },
								conversationId: runtime.conversationId,
								background: true,
							});
							const child = await tx.forkConversation(runtime.conversationId, at, {
								ownership: { kind: "task", taskId: anchor },
							});
							fork = child.id;
						}
					}
					if (fork !== undefined || !wrote) return undefined;
					return done;
				}, context);
				if (fork !== undefined) {
					const target = await runtime.conversation(fork, context);
					if (target !== undefined) {
						await target.submit(
							inputDraft(
								{ kind: "plugin", plugin: selfImprovementPlugin.name, name: "Self-improvement" },
								REVIEW_PROMPT,
								[],
							),
							context,
						);
					}
					return runtime.commit(() => done, context);
				}
				return undefined;
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});

	const Curate = defineTask<null, CurateState, null, object>({
		name: selfImprovementPlugin.id("curator"),
		version: 1,
		initial: () => ({ phase: "curate" }) as const,
		phases: {
			curate: async (_task, runtime, context) => {
				const hours = Math.max(1, inEffectOf(session()).curatorHours);
				// First sight: defer the first pass by one interval (a fresh library is never touched at once).
				if ((await runtime.memo<boolean>(DEFERRED, context)) === undefined) {
					await runtime.memo(DEFERRED, true, context);
					return runtime.sleepUntil(after(hours, runtime.now()), { phase: "curate" } as const, context);
				}
				const effect = inEffectOf(session());
				if (effect.curator) {
					try {
						await curatePass(runtime, effect.staleDays, effect.archiveDays, context);
					} catch (error) {
						if (context.abortSignal?.aborted === true) throw error;
						runtime.report(error);
					}
				}
				const next = inEffectOf(session()).curator ? Math.max(1, inEffectOf(session()).curatorHours) : 1;
				return runtime.sleepUntil(after(next, runtime.now()), { phase: "curate" } as const, context);
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});

	return defineExtension({
		name: selfImprovementPlugin.id("background"),
		tasks: [Anchor, ReviewSkills, Curate],
		hooks: [
			hook(GenerationTask, {
				// Only when there is work to do for this session's agents; the task reads the switches again.
				afterRun: async (run) => {
					const effect = inEffectOf(session());
					if (!effect.review && !effect.curator) return undefined;
					return { tasks: [hookTask(ReviewSkills, { first: run.first })] };
				},
			}),
		],
	});
}

/** Whether `conversation` is top-level (no owner task), read in `tx`. */
async function topLevelIn(tx: Tx, conversation: ConversationId): Promise<boolean> {
	return (await tx.conversation(conversation))?.owner === undefined;
}

/** One curator pass over the conversation's skills folder (`.pi/skills`). */
async function curatePass(
	runtime: TaskRuntime<null, CurateState, null, object>,
	staleDays: number,
	archiveDays: number,
	context: Context,
): Promise<void> {
	const env = await runtime.env(context);
	if (env === undefined) return;
	const joined = await env.joinPath([env.cwd, ".pi", "skills"], context);
	if (!joined.ok) return;
	await curateSkills(env, joined.value, staleDays, archiveDays, runtime.now(), context);
}
