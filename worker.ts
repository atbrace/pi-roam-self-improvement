// The self-improvement plugin on a session's worker: the kind's own tools (make, config, switch, configure), the
// skill_manage and memory tools with their prompt sections (given through the nearest held thing with Use while the
// kind is in effect), and the always-installed extension with the review and curator tasks.
// The registries are read from an object's `self` (a facet's setup only contributes), so the part comes from a
// host-lifetime object of its own.

import {
	type Context,
	contribute,
	defineFacet,
	forbidden,
	PI_WORKSPACE,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	HarnessPlugins,
	type HarnessTool,
	type HeldThing,
	managedPart,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { agentTools } from "./agent-tools.ts";
import { backgroundExtension } from "./background.ts";
import {
	SelfImprovementMemoryKind,
	type SelfImprovementToolsId,
	SelfImprovementToolsKind,
	SKILLS_SWITCHES,
	SKILLS_VALUES_DEFAULT,
} from "./contract.ts";
import { setInEffect } from "./effect.ts";
import { ensureWorkspaceMemory, setMemoryHeld, setMemoryScope } from "./memory-scope.ts";
import { memorySection } from "./memory-section.ts";
import { memoryTool } from "./memory-tool.ts";
import { selfImprovementPlugin } from "./plugin.ts";
import { skillManageTool } from "./skill-manage.ts";
import { skillsSection } from "./skills-section.ts";

/** A thing of the kind the agent holds. */
export type Held = HeldThing<typeof SelfImprovementToolsKind>;

/** The tools, made once (they read nothing of the thing until a call). */
const skillTool = skillManageTool();
const rememberTool = memoryTool();

/** The sections, made once. */
const skills = skillsSection();
const remember = memorySection();

export default defineFacet((host, self) => {
	agentTools(self);
	// The session's id, read in the host-lifetime object; the part runs after the contribution was taken.
	let session: string | undefined;
	contribute(host, selfImprovementPlugin.id("background"), (part) => {
		const id = part.registry(WorkerRuntime).value.session;
		session = id;
		part.contribute(HarnessPlugins, [backgroundExtension(() => id)]);
	});
	/**
	 * The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
	 * again.
	 */
	let nearestNow: SelfImprovementToolsId | undefined;
	const inEffectNow = (thing: SelfImprovementToolsId) => thing === nearestNow;
	thingHarness(self, SelfImprovementToolsKind, (things, objects) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		// The memory scope: the workspace above the session's own (Global when none).
		setMemoryScope(objects.here.info.value.parent ?? PI_WORKSPACE);
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (session === undefined) return {};
		if (nearest === undefined || use === undefined) {
			setInEffect(session, {
				memory: false,
				skills: false,
				review: false,
				curator: false,
				...SKILLS_VALUES_DEFAULT,
			});
			return {};
		}
		const disabled = use.disabled.value;
		const interval = use.interval.value;
		const staleDays = use.staleDays.value;
		const archiveDays = use.archiveDays.value;
		const curatorHours = use.curatorHours.value;
		setInEffect(session, {
			memory: !disabled.includes("memory"),
			skills: !disabled.includes("skills"),
			review: !disabled.includes("review"),
			curator: !disabled.includes("curator"),
			interval: interval > 0 ? interval : SKILLS_VALUES_DEFAULT.interval,
			staleDays: staleDays > 0 ? staleDays : SKILLS_VALUES_DEFAULT.staleDays,
			archiveDays: archiveDays > 0 ? archiveDays : SKILLS_VALUES_DEFAULT.archiveDays,
			curatorHours: curatorHours > 0 ? curatorHours : SKILLS_VALUES_DEFAULT.curatorHours,
		});
		const tools: HarnessTool[] = [];
		const prompt = [];
		if (!disabled.includes("skills")) {
			tools.push(guarded(skillTool, nearest, inEffectNow));
			prompt.push(skills);
		}
		if (!disabled.includes("memory")) {
			tools.push(guarded(rememberTool, nearest, inEffectNow));
			prompt.push(remember);
		}
		return {
			tools,
			prompt,
			// Make sure the workspace's memory thing exists before the first request (the memory tool ensures it too).
			effect: async (_h, context) => {
				try {
					await ensureWorkspaceMemory(context);
				} catch {
					// The memory tool asks again at its use.
				}
			},
			...managedPart(disabled),
			again: againAll(
				againWhen([use.disabled], (off) => SKILLS_SWITCHES.filter((name) => off.includes(name)).join(",")),
				againWhen([use.interval, use.staleDays, use.archiveDays, use.curatorHours], (now) => now),
			),
		};
	});
	// The workspace memory: the memory things the session holds (one per workspace at or above the session, nearest
	// last); the section reads them at render. The scope is set here too, so the memory tool knows it even before the
	// tools kind's part runs.
	thingHarness(self, SelfImprovementMemoryKind, (things, objects) => {
		setMemoryHeld(things);
		setMemoryScope(objects.here.info.value.parent ?? PI_WORKSPACE);
		return {};
	});
});

/**
 * `tool` offered to the model, refusing a call once `held` is no longer the thing in effect (`inEffectNow`), its
 * reference no longer gives the agents Use.
 */
function guarded(tool: HarnessTool, held: Held, inEffectNow: (thing: SelfImprovementToolsId) => boolean): HarnessTool {
	return {
		...tool,
		execute: async (args, api, context) => {
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffectNow(held.thing))
				throw forbidden(`pi-roam-self-improvement: ${tool.name} comes from settings no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`pi-roam-self-improvement: ${tool.name} is no longer given here`);
			return tool.execute(args, api, context);
		},
	} as HarnessTool;
}

/**
 * Waits until `state` leaves `loading` (its reference ending ends the wait too); rejects only with `context`'s abort
 * reason.
 */
async function settled(state: Held["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
