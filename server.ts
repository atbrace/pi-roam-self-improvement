// The self-improvement plugin on the server: its tools kind registered with the things layer (`thingServer`) over its
// switches and values, a value per thing (`SkillsSettings`): written by the kind's `making` from its input,
// changed by a switch or `configure` in the value's transaction (two at once both hold), and retired with its thing by
// the base. The plugin makes no thing itself but through its `seed`, and one memory thing per workspace on
// first ask (`MemoryStore.ensure`, the memory-for remote).

import {
	type Admission,
	allow,
	arr,
	constant,
	defineFacet,
	deny,
	method,
	obj,
	type PiRoamPrincipal,
	str,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ArchiveDays,
	CuratorHours,
	Disabled,
	Interval,
	type MemoryEdited,
	MemoryFor,
	type MemoryOpInput,
	SelfImprovementMemoryId,
	SelfImprovementMemoryKind,
	SelfImprovementToolsKind,
	SKILLS_SWITCHES,
	SKILLS_VALUES_DEFAULT,
	type SkillsSwitch,
	StaleDays,
	WORKSPACE_MEMORY_LIMIT,
} from "./contract.ts";
import { applyMemoryOp, overflowMessage } from "./memory.ts";
import { selfImprovementPlugin } from "./plugin.ts";

/** The switches the kind knows among `names`, in its order (`manage` last), each once. */
const inKindOrder = (names: readonly string[]): SkillsSwitch[] =>
	SKILLS_SWITCHES.filter((name) => names.includes(name));

/**
 * Each self-improvement thing's switches off and values: every switch on and the default values until written. Not
 * `tools`: that name, `pi-roam-self-improvement.tools`, is the kind's own.
 */
const SkillsSettings = selfImprovementPlugin.thingValue(SelfImprovementToolsKind, "settings", {
	version: 2,
	schema: obj({
		disabled: Disabled,
		interval: Interval,
		staleDays: StaleDays,
		archiveDays: ArchiveDays,
		curatorHours: CuratorHours,
	}),
	empty: { disabled: [], ...SKILLS_VALUES_DEFAULT },
	// Version 1 held only `disabled` and `interval` (and the old switch names): fill the rest.
	migrate: (old) => {
		const v = (old ?? {}) as { disabled?: string[]; interval?: number };
		return {
			...SKILLS_VALUES_DEFAULT,
			disabled: inKindOrder(v.disabled ?? []),
			interval: typeof v.interval === "number" && v.interval > 0 ? v.interval : SKILLS_VALUES_DEFAULT.interval,
		};
	},
});

export default defineFacet((host) => {
	thingServer(host, SelfImprovementToolsKind, {
		values: [SkillsSettings],
		implement: ({ thing, self }) => {
			const settings = SkillsSettings.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([{ disabled }]) => inKindOrder(disabled)),
				interval: () => self.derive([settings.value], ([{ interval }]) => interval),
				staleDays: () => self.derive([settings.value], ([{ staleDays }]) => staleDays),
				archiveDays: () => self.derive([settings.value], ([{ archiveDays }]) => archiveDays),
				curatorHours: () => self.derive([settings.value], ([{ curatorHours }]) => curatorHours),
				switchTool: async ({ tool, on }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: SkillsSwitch[] = [];
					await settings.update((current) => {
						const off = inKindOrder(current.disabled);
						written = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						current.disabled = [...written];
						return current;
					}, ctx);
					return written;
				},
				configure: async (change, ctx) => {
					let values = SKILLS_VALUES_DEFAULT;
					await settings.update((current) => {
						current.interval = change.interval ?? current.interval;
						current.staleDays = change.staleDays ?? current.staleDays;
						current.archiveDays = change.archiveDays ?? current.archiveDays;
						current.curatorHours = change.curatorHours ?? current.curatorHours;
						// Archive never before stale: a thing made with fewer archive days follows its stale days.
						if (current.archiveDays < current.staleDays) current.archiveDays = current.staleDays;
						values = {
							interval: current.interval,
							staleDays: current.staleDays,
							archiveDays: current.archiveDays,
							curatorHours: current.curatorHours,
						};
						return current;
					}, ctx);
					return values;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const staleDays = input.staleDays ?? SKILLS_VALUES_DEFAULT.staleDays;
			await SkillsSettings.start(
				thing,
				{
					disabled: inKindOrder(input.disabled ?? []),
					interval: input.interval ?? SKILLS_VALUES_DEFAULT.interval,
					staleDays,
					archiveDays: Math.max(input.archiveDays ?? SKILLS_VALUES_DEFAULT.archiveDays, staleDays),
					curatorHours: input.curatorHours ?? SKILLS_VALUES_DEFAULT.curatorHours,
				},
				ctx,
			);
		},
	});
	memoryServer(host);
});

/** A workspace memory thing's entries: its state, held in the thing's value and written by `edit`. */
const MemoryEntries = selfImprovementPlugin.thingValue(SelfImprovementMemoryKind, "entries", {
	version: 1,
	schema: obj({ entries: arr(str()) }),
	empty: { entries: [] },
});

/** The memory thing of each workspace (keyed by the workspace the memory scope names: "" is Pi). */
const MemoryOf = selfImprovementPlugin.table("memory-of", {
	version: 1,
	columns: { workspace: WorkspaceId, memory: SelfImprovementMemoryId },
	key: ["workspace"],
});

/** The plugin's own store: the workspace memories' ids and the one write that makes or finds a workspace's memory. */
export const MemoryStore = selfImprovementPlugin.local("memory-store", {
	version: 1,
	params: {},
	members: {
		/** The memory thing of the workspace ("": Pi), made when the workspace has none. */
		ensure: method(obj({ workspace: WorkspaceId }), obj({ memory: SelfImprovementMemoryId })),
	},
});

/** One admitted worker: a value that never changes, so an unchanged one re-admits nobody. */
const ADMITTED: Admission<Record<string, never>> = allow({});
/** A caller that is not a session's own worker. */
const NOT_WORKER: Admission<never> = deny("pi-roam-self-improvement: a session's own worker only");

/** `MemoryFor`'s admission: a session's own worker (the thing itself checks the caller's ticks). */
function admitWorker(
	_params: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	_self: unknown,
): Watchable<Admission<Record<string, never>>> {
	return constant(principal.kind === "worker" ? ADMITTED : NOT_WORKER);
}

/** Serves the workspace memory kind and `MemoryFor` (the memory thing of a workspace, made on first ask). */
function memoryServer(host: Parameters<typeof thingServer>[0]): void {
	thingServer(host, SelfImprovementMemoryKind, {
		values: [MemoryEntries],
		implement: ({ thing, self }) => {
			const stored = MemoryEntries.at(self, thing);
			return {
				entries: () => self.derive([stored.value], ([{ entries }]) => entries),
				edit: async ({ ops }, ctx) => {
					let result: MemoryEdited = { ok: false, changed: false, entries: [], applied: [], error: "no edit" };
					await stored.update((current) => {
						const before = [...current.entries];
						let entries = before;
						let changed = false;
						let note: string | undefined;
						const applied: MemoryOpInput[] = [];
						for (const op of ops) {
							const change = applyMemoryOp(entries, op);
							if (!change.ok) {
								result = {
									ok: false,
									changed: false,
									entries: before,
									applied: [],
									error: `${change.error} (entries below)`,
								};
								return current;
							}
							entries = change.entries;
							if (change.changed) {
								changed = true;
								applied.push({
									action: op.action,
									...(op.content === undefined ? {} : { content: op.content }),
									...(op.old_text === undefined ? {} : { old_text: op.old_text }),
								});
							}
							if (change.note !== undefined) note = change.note;
						}
						const overflow = overflowMessage(entries, WORKSPACE_MEMORY_LIMIT);
						if (overflow !== undefined) {
							result = { ok: false, changed: false, entries: before, applied: [], error: overflow };
							return current;
						}
						if (changed) current.entries = entries;
						result = { ok: true, changed, entries, applied, ...(note === undefined ? {} : { note }) };
						return current;
					}, ctx);
					return result;
				},
			};
		},
		making: async ({ thing }, ctx) => {
			await MemoryEntries.start(thing, { entries: [] }, ctx);
		},
	});
	host.serve(MemoryStore, (_params, self) => {
		const rows = self.table(MemoryOf);
		const things = self.get(Things, {});
		return {
			ensure: async ({ workspace }, ctx) => {
				const known = await self.tx(async (tx) => (await tx.get(rows, { workspace }))?.memory, ctx);
				if (known !== undefined) return { memory: known };
				const pi = await things.pi({}, ctx);
				const at = workspace === "" ? pi : workspace;
				const made = await makeThing(
					things,
					SelfImprovementMemoryKind,
					{
						workspace: at,
						name: "Memory",
						input: {},
						by: { kind: "plugin", plugin: selfImprovementPlugin.name },
						...(at === pi ? { fixed: true as const } : {}),
					},
					ctx,
				);
				await self.tx(async (tx) => {
					tx.put(rows, { workspace, memory: made.thing });
				}, ctx);
				return { memory: made.thing };
			},
		};
	});
	host.serve(
		MemoryFor,
		({ workspace }, _principal, _admitted, self) => {
			const store = self.get(MemoryStore, {});
			return { ensure: (_args, ctx) => store.ensure({ workspace }, ctx) };
		},
		{ admit: admitWorker },
	);
}
