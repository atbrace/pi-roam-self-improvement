// The memory prompt section (tagged "memory"): two blocks, frozen per conversation once it has something (so the
// provider's prefix cache holds while a conversation runs):
//   WORKSPACE MEMORY: the workspace's memory thing (shared by everyone working there), read live from the held thing's
//                     reference at each render (the MemoryKind part's list through memory-scope);
//   DEVICE MEMORY:    this machine's memory file (~/.config/pi/memory/MEMORY.md), read through the prompt's env.
// A conversation with nothing yet is not frozen: memory written later shows at the next request, then stays frozen.

import { withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type PromptSection, section } from "@earendil-works/pi-roam/v1/worker";
import { DEVICE_MEMORY_LIMIT, WORKSPACE_MEMORY_LIMIT } from "./contract.ts";
import { readMemory, usageOf } from "./memory.ts";
import { memoryHeld } from "./memory-scope.ts";

/** The workspace memory block's title (prompts are never translated). */
export const WORKSPACE_TITLE = "WORKSPACE MEMORY (shared notes for this workspace)";

/** The device memory block's title. */
export const DEVICE_TITLE = "DEVICE MEMORY (notes about this machine)";

/** The header line of a memory block: title, percent and chars against the limit. */
export function memoryHeader(title: string, entries: readonly string[], limit: number): string {
	const { chars, percent } = usageOf(entries, limit);
	return `${title} [${percent}% — ${chars}/${limit} chars]`;
}

/** One block: header, rule, entries joined by §; undefined when there are none. */
export function memoryText(title: string, entries: readonly string[], limit: number): string | undefined {
	if (entries.length === 0) return undefined;
	return [memoryHeader(title, entries, limit), "§".repeat(46), entries.join("\n§\n")].join("\n");
}

/** The whole section text: the workspace's memory then this machine's; undefined when both are empty. */
export function memoryBlock(workspace: readonly string[], device: readonly string[]): string | undefined {
	const parts = [
		memoryText(WORKSPACE_TITLE, workspace, WORKSPACE_MEMORY_LIMIT),
		memoryText(DEVICE_TITLE, device, DEVICE_MEMORY_LIMIT),
	].filter((part): part is string => part !== undefined);
	return parts.length === 0 ? undefined : parts.join("\n\n");
}

/** The section: frozen per conversation once it has something (see the file's head). */
export function memorySection(): PromptSection {
	const frozen = new Map<string, string>();
	return section("memory", async ({ conversationId, env }, context) => {
		const key = conversationKey(conversationId);
		const kept = frozen.get(key);
		if (kept !== undefined) return kept;
		const held = memoryHeld().at(-1);
		const workspace = held === undefined ? [] : (withTicks(held.ref, "read")?.entries.value ?? []);
		const device = env === undefined ? [] : await readMemory(env, context);
		const block = memoryBlock(workspace, device);
		if (block !== undefined) frozen.set(key, block);
		return block;
	});
}
