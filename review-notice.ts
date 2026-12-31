// The end-of-turn review's notice in the conversation's transcript: what the review changed, as one entry beside the
// conversation it reviewed (pi-roam-self-improvement.review, drawn by a web facet's review notice).
//
// The review runs in a fork owned by a review anchor (background.ts). While the fork works, the memory and
// skill_manage tools it calls note each change in the fork's review log (a conversation document). When the fork's run
// answers, the ReviewSkills task of that conversation publishes the log as one notice entry in the parent conversation
// and clears it. A conversation a person talks in keeps no log (nothing reads it).

import type { Context } from "@earendil-works/pi-roam/v1";
import { type ConversationId, defineDoc, type ToolExecutionApi, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { type ReviewAction, ReviewNotice } from "./contract.ts";
import { selfImprovementPlugin } from "./plugin.ts";

/** The review anchor task's kind: a conversation owned by one is a review fork. */
const ANCHOR_KIND = selfImprovementPlugin.id("review-anchor");

/** A review fork's changes so far: the tools note them; `publishReviewNotice` copies them out and clears the log. */
export const ReviewLogDoc = defineDoc<{ actions: ReviewAction[] }>({
	kind: selfImprovementPlugin.id("review-log"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ actions: [] }),
	checkpointWhen: () => true,
});

/**
 * Notes `actions` in this conversation's review log when the conversation is a review fork of ours (owned by a review
 * anchor); anything else is ignored. Two commits: the read (no write: never reaches storage), then the write.
 */
export async function noteReviewActions(
	api: Pick<ToolExecutionApi, "commit" | "conversationId">,
	actions: readonly ReviewAction[],
	context: Context,
): Promise<void> {
	if (actions.length === 0) return;
	const ours = await api.commit(async (tx) => {
		const rec = await tx.conversation(api.conversationId);
		const owner = rec?.owner;
		if (owner === undefined || rec?.parent === undefined) return false;
		return (await tx.task(owner.taskId))?.kind === ANCHOR_KIND;
	}, context);
	if (ours !== true) return;
	await api.commit(async (tx) => {
		const log = await tx.doc(ReviewLogDoc, api.conversationId);
		log.actions = [...log.actions, ...actions];
	}, context);
}

/** Publishes a review fork's log as one notice entry in the parent conversation, then clears the log. */
export async function publishReviewNotice(tx: Tx, fork: ConversationId): Promise<void> {
	const rec = await tx.conversation(fork);
	const owner = rec?.owner;
	const parent = rec?.parent?.conversationId;
	if (owner === undefined || parent === undefined) return;
	if ((await tx.task(owner.taskId))?.kind !== ANCHOR_KIND) return;
	const log = await tx.doc(ReviewLogDoc, fork);
	if (log.actions.length === 0) return;
	const actions: ReviewAction[] = [...log.actions];
	log.actions = [];
	await tx.appendEntry(ReviewNotice, parent, { data: { actions } });
}
