// The self-improvement tools kind's own tools for a session's agents: `make`, `config`, `switch` and `configure`, given
// while the `manage` switch is on where the kind's thing is in effect (`managedTools`).

import {
	agentTool,
	bool,
	Locate,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	type Static,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	type GivenAnswer,
	getThingWith,
	inEffectAt,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeAsAgents,
	managedTools,
	noPlace,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ArchiveDays,
	CuratorHours,
	Disabled,
	Interval,
	SelfImprovementToolsId,
	SelfImprovementToolsKind,
	SKILLS_CHANGE_FIELDS,
	SKILLS_VALUES_DEFAULT,
	type SkillsSwitch,
	SkillsValues,
	StaleDays,
} from "./contract.ts";

/** Where a make applies for the agent that made it. */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** A thing's switches and values, as `config` answers them. */
const Config = obj({
	disabled: Disabled,
	interval: Interval,
	staleDays: StaleDays,
	archiveDays: ArchiveDays,
	curatorHours: CuratorHours,
});

/** Where a thing's id comes from, as the tools' descriptions say it. */
const FROM = `\`thing\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The self-improvement kind's tools for the agents, as `thingTools` takes them. */
export const SELF_IMPROVEMENT_TOOLS: KindToolsDeclaration = {
	description:
		"Self-improvement: the agent's own skills and memory, the end-of-turn review, and the curator that " +
		"ages what it wrote.",
	tools: (objects) =>
		managedTools(objects.here, SelfImprovementToolsKind, [make(objects), config(), switchOne(), configure()]),
};

/** Gives the session's agents the kind's own tools (`self`: the worker facet's). */
export function agentTools(self: Parameters<typeof thingTools>[0]): void {
	thingTools(self, SelfImprovementToolsKind, SELF_IMPROVEMENT_TOOLS);
}

/** `make`: self-improvement settings at a place, from those in effect there. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes self-improvement settings in your session, or in a place (${WORKSPACE_FROM}; one place holds one), ` +
			"starting from those in effect there; `disabled` lists the switches off (`memory`, `skills`, `review`, " +
			"`curator`, and `manage`: make, config, switch and configure), `interval` the turns between " +
			"end-of-turn reviews, `staleDays` and `archiveDays` the curator's cutoffs, `curatorHours` its interval. " +
			`Answers \`{ thing, applies }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled), ...SKILLS_CHANGE_FIELDS }),
		structuredOutputSchema: obj({ thing: SelfImprovementToolsId, applies: Applies }),
		execute: async ({ workspace, disabled, interval, staleDays, archiveDays, curatorHours }, _api, context) => {
			const made = await chord(async (ctx) => {
				const nearest = withTicks(await inEffectAt(here, workspace, SelfImprovementToolsKind, ctx), "read");
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = {
					disabled: disabled ?? nearest?.disabled.value ?? [],
					interval: interval ?? nearest?.interval.value ?? SKILLS_VALUES_DEFAULT.interval,
					staleDays: staleDays ?? nearest?.staleDays.value ?? SKILLS_VALUES_DEFAULT.staleDays,
					archiveDays: archiveDays ?? nearest?.archiveDays.value ?? SKILLS_VALUES_DEFAULT.archiveDays,
					curatorHours: curatorHours ?? nearest?.curatorHours.value ?? SKILLS_VALUES_DEFAULT.curatorHours,
				};
				return {
					thing: await makeAsAgents(
						here,
						workspace,
						SelfImprovementToolsKind,
						{ name: "Self-improvement", input },
						ctx,
					),
					onPath,
				};
			}, context);
			const applies = made.onPath
				? APPLIES[await given(SelfImprovementToolsKind, made.thing, context)]
				: "elsewhere";
			return answered({ thing: made.thing, applies });
		},
	});
}

/** `config`: which switches self-improvement settings have off, and their values. */
function config() {
	return defineTool({
		name: "config",
		description:
			"Reads which switches self-improvement settings have off (`memory`, `skills`, `review`, `curator`, " +
			`\`manage\`) and their values (${FROM}).`,
		parameters: obj({ thing: SelfImprovementToolsId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ thing }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(SelfImprovementToolsKind, thing, "read", ctx);
					return {
						disabled: read.disabled.value,
						interval: read.interval.value,
						staleDays: read.staleDays.value,
						archiveDays: read.archiveDays.value,
						curatorHours: read.curatorHours.value,
					};
				}, context),
			),
	});
}

/** `switch`: one switch flipped on or off, the others kept. */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			"Switches `tool` (`memory`, `skills`, `review`, `curator`, or `manage`: make, config, switch and " +
			`configure) on (\`on: true\`) or off in self-improvement settings you may edit (${FROM}); ` +
			"the other switches stay. Answers `{ disabled }`.",
		parameters: obj({
			thing: SelfImprovementToolsId,
			tool: oneOf("memory", "skills", "review", "curator", "manage"),
			on: bool(),
		}),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ thing, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) =>
						(await getThingWith(SelfImprovementToolsKind, thing, "edit", ctx)).switchTool(
							{ tool: tool as SkillsSwitch, on },
							ctx,
						),
					context,
				),
			}),
	});
}

/** `configure`: the values given changed, the others kept. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes the values you give of self-improvement settings you may edit (${FROM}): ` +
			"`interval` (turns between reviews), `staleDays` and `archiveDays` (the curator's cutoffs), " +
			"`curatorHours` (its interval). Answers the values now.",
		parameters: obj({ thing: SelfImprovementToolsId, ...SKILLS_CHANGE_FIELDS }),
		structuredOutputSchema: SkillsValues,
		execute: async ({ thing, ...change }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SelfImprovementToolsKind, thing, "edit", ctx)).configure(change, ctx),
					context,
				),
			),
	});
}
