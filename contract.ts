// The self-improvement tools kind (`pi-roam-self-improvement.tools`): the skills an agent writes for itself with
// `skill_manage`, the memory it keeps with `memory`, and the background passes that tend them: the end-of-turn review
// (every `interval` turns) and the curator (every `curatorHours` hours).
// A switch is no tick: Edit flips one switch in its value's transaction (`switchTool`), so flips at once by several
// people or calls all hold. `disabled` holds only the switches the kind knows: `memory`, `skills`, `review`, `curator`
// and `manage` (the agents may manage these tools with the kind's own tools); one absent is on. Agents switch them only
// at Admin: it changes what agents may do. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { selfImprovementPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The switches, `manage` last, in the order tools list them. */
export const SKILLS_SWITCHES = ["memory", "skills", "review", "curator", MANAGE] as const;

/** A self-improvement switch (`memory`, `skills`, `review`, `curator` or `manage`). */
export const SkillsSwitch = oneOf(...SKILLS_SWITCHES);

/** A self-improvement switch (see `SkillsSwitch`). */
export type SkillsSwitch = (typeof SKILLS_SWITCHES)[number];

/** The self-improvement switches off (absent: on). */
export const Disabled = arr(SkillsSwitch);

/** Turns between two end-of-turn reviews, before the values say otherwise. */
export const DEFAULT_INTERVAL = 5;

/** Turns between two end-of-turn reviews: at least one, at most 50. */
export const Interval = int({ min: 1, max: 50 });

/** Days a skill may go untouched before the curator marks it stale. */
export const DEFAULT_STALE_DAYS = 14;

/** Days a skill untouched before the curator marks it stale: 1 to 365. */
export const StaleDays = int({ min: 1, max: 365 });

/** Days a skill may go untouched before the curator archives it. */
export const DEFAULT_ARCHIVE_DAYS = 30;

/** Days a skill untouched before the curator archives it: 2 to 3650 (never fewer than the stale days in effect). */
export const ArchiveDays = int({ min: 2, max: 3650 });

/** Hours between two curator passes, before the values say otherwise. */
export const DEFAULT_CURATOR_HOURS = 7 * 24;

/** Hours between two curator passes: 1 to 8760 (a year). */
export const CuratorHours = int({ min: 1, max: 8760 });

/** The fields of a change of the self-improvement values (`SkillsChange`), for a tool's parameters too. */
export const SKILLS_CHANGE_FIELDS = {
	interval: opt(Interval),
	staleDays: opt(StaleDays),
	archiveDays: opt(ArchiveDays),
	curatorHours: opt(CuratorHours),
};

/** A change of the self-improvement values: each field given replaces its own, each left out is kept. */
export const SkillsChange = obj(SKILLS_CHANGE_FIELDS);

/** The self-improvement values. */
export const SkillsValues = obj({
	interval: Interval,
	staleDays: StaleDays,
	archiveDays: ArchiveDays,
	curatorHours: CuratorHours,
});

/** The self-improvement values (see `SkillsValues`). */
export type SkillsValues = Static<typeof SkillsValues>;

/** The values a thing starts from when its input leaves them out. */
export const SKILLS_VALUES_DEFAULT: SkillsValues = {
	interval: DEFAULT_INTERVAL,
	staleDays: DEFAULT_STALE_DAYS,
	archiveDays: DEFAULT_ARCHIVE_DAYS,
	curatorHours: DEFAULT_CURATOR_HOURS,
};

/**
 * The self-improvement tools: which switches are off and the values (state), changed with Edit; Use gives them to
 * agents.
 */
export const SelfImprovementToolsKind = selfImprovementPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		disabled: Disabled,
		interval: int(),
		staleDays: int(),
		archiveDays: int(),
		curatorHours: int(),
	},
	methods: {
		// One switch flipped in its value's transaction, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: SkillsSwitch, on: bool() }), Disabled),
		// The values given changed in their value's transaction, the others kept. Answers the values then.
		configure: method(SkillsChange, SkillsValues),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled", "interval", "staleDays", "archiveDays", "curatorHours"],
			atLeast: viewer,
		},
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one.
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: opt(Disabled), ...SKILLS_CHANGE_FIELDS }),
	seed: { name: "Self-improvement", input: {} },
});

/** A self-improvement tools thing's id. */
export type SelfImprovementToolsId = IdOf<typeof SelfImprovementToolsKind>;

/** A self-improvement tools thing's id as a schema (see `SelfImprovementToolsKind`). */
export const SelfImprovementToolsId = str<SelfImprovementToolsId>();

/** The skill tool's name: a direct tool, called by the model and by the end-of-turn reviewer alike. */
export const SKILL_TOOL = "skill_manage";

/** The memory tool's name: a direct tool. */
export const MEMORY_TOOL = "memory";

/** A skill's name: kebab case starting with a letter, at most 64 characters (its folder's name). */
export const SKILL_NAME_PATTERN = "^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$";

/** The workspace memory's limit in characters (the workspace's memory thing). */
export const WORKSPACE_MEMORY_LIMIT = 2200;

/** The device memory's limit in characters (this machine's memory file). */
export const DEVICE_MEMORY_LIMIT = 1375;

/** A memory scope: workspace (the workspace's shared memory thing) or device (facts about this machine). */
export const MemoryScope = oneOf("workspace", "device");

/** A memory scope (see MemoryScope). */
export type MemoryScope = Static<typeof MemoryScope>;

/** One change of a memory store: add an entry, patch a span of one, or remove one. */
export const MemoryOpSchema = obj({
	action: oneOf("add", "patch", "remove"),
	content: opt(str()),
	old_text: opt(str()),
});

/** One change of a memory store (see MemoryOpSchema). */
export type MemoryOpInput = Static<typeof MemoryOpSchema>;

/** What an edit of a memory store answers: the entries after it, the ops that changed something, or why refused. */
export const MemoryEdited = obj({
	ok: bool(),
	changed: bool(),
	entries: arr(str()),
	applied: arr(MemoryOpSchema),
	note: opt(str()),
	error: opt(str()),
});

/** What an edit of a memory store answers (see MemoryEdited). */
export type MemoryEdited = Static<typeof MemoryEdited>;

/**
 * A workspace's memory: the agent's shared notes across the sessions of one workspace (the workspace above the
 * session's own, or Pi for a session at the root), one thing per workspace, made by the plugin's server code when a
 * session first needs it (the memory-for remote). Every party of the workspace reads it; the sessions' agents and
 * people at Editor write it. The entries hold what a workspace teaches: its conventions, paths and lessons.
 */
export const SelfImprovementMemoryKind = selfImprovementPlugin.thing("memory", {
	version: 1,
	// Only the plugin's server code makes one: read the server's memory-for remote.
	state: { entries: arr(str()) },
	methods: {
		/** Applies ops in order in the value's transaction, the limit checked on the batch's final result. */
		edit: method(obj({ ops: arr(MemoryOpSchema) }), MemoryEdited),
	},
	ticks: {
		read: { label: messages.message("tickReadMemory"), gives: ["entries"], atLeast: viewer },
		// The sessions' agents (Participant on what lives above their session) and people at Editor write it.
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "edit"],
			atLeast: { people: editor, agents: "participant" as const },
		},
	},
	input: obj({}),
});

/** A self-improvement memory thing's id. */
export type SelfImprovementMemoryId = IdOf<typeof SelfImprovementMemoryKind>;

/** A self-improvement memory thing's id as a schema. */
export const SelfImprovementMemoryId = str<SelfImprovementMemoryId>();

/**
 * A workspace's memory thing id, made on the first ask (ensure): served by the plugin's server, admitted for a
 * session's own worker. A workspace of "" is Pi, whatever its id.
 */
export const MemoryFor = selfImprovementPlugin.remote("memory-for", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The memory thing of the workspace, made now if it has none. */
		ensure: method(obj({}), obj({ memory: SelfImprovementMemoryId })),
	},
});

/** One change the end-of-turn review made: a skill it created, patched or deleted, or a memory entry it changed. */
export type ReviewAction =
	| { readonly kind: "skill"; readonly action: "created" | "patched" | "deleted"; readonly name: string }
	| {
			readonly kind: "memory";
			readonly scope: MemoryScope;
			readonly action: "add" | "patch" | "remove";
			readonly preview: string;
	  };

/** What an end-of-turn review changed, as its notice in the transcript carries it (a changed shape is a new kind). */
export type ReviewNoticeData = {
	readonly actions: ReviewAction[];
};

/** The end-of-turn review's notice in a conversation's transcript: what the review changed. */
export const ReviewNotice = selfImprovementPlugin.entry<ReviewNoticeData>("review");
