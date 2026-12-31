// What the memory tools and section know of the session's memory on a worker: the workspace whose memory it uses (the
// session workspace's parent, "" for Pi when it has none) and the held memory things the harness part was given
// (nearest last). Both are set when the pi-roam-self-improvement harness parts are evaluated and read at use.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { MemoryFor, type SelfImprovementMemoryKind } from "./contract.ts";

/** The held memory things of the session (nearest last), as the harness part was last given them. */
let held: readonly HeldThing<typeof SelfImprovementMemoryKind>[] = [];

/** Sets the held memory things (the MemoryKind part, at each evaluation). */
export function setMemoryHeld(things: readonly HeldThing<typeof SelfImprovementMemoryKind>[]): void {
	held = things;
}

/** The held memory things now (the section reads this at each render). */
export function memoryHeld(): readonly HeldThing<typeof SelfImprovementMemoryKind>[] {
	return held;
}

/** The workspace whose memory the session uses; undefined until the harness part was evaluated. */
let scope: WorkspaceId | undefined;

/** Sets the memory scope's workspace (the session workspace's parent, "" for Pi). */
export function setMemoryScope(workspace: WorkspaceId): void {
	scope = workspace;
}

/** The memory scope's workspace now. */
export function memoryScope(): WorkspaceId | undefined {
	return scope;
}

/** Asks the server to ensure the workspace's memory thing exists (made on the first ask; safe to repeat). */
export async function ensureWorkspaceMemory(context: Context): Promise<void> {
	const workspace = scope;
	if (workspace === undefined) return;
	await chord(async (ctx) => {
		const asked = await ctx.get(MemoryFor, { workspace });
		await asked.ensure({}, ctx);
	}, context);
}
