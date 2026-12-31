// What is in effect for one session, as the worker's part last read it off the nearest self-improvement thing it was
// given: the switches (`memory`, `skills`, `review`, `curator`) and the values (`interval`, `staleDays`, `archiveDays`,
// `curatorHours`). The tools, the prompt sections and the background tasks read it at each use; each session's worker
// process holds its own map.

import { DEFAULT_ARCHIVE_DAYS, DEFAULT_CURATOR_HOURS, DEFAULT_INTERVAL, DEFAULT_STALE_DAYS } from "./contract.ts";

/** What is in effect for one session. */
export type InEffect = {
	readonly memory: boolean;
	readonly skills: boolean;
	readonly review: boolean;
	readonly curator: boolean;
	readonly interval: number;
	readonly staleDays: number;
	readonly archiveDays: number;
	readonly curatorHours: number;
};

/** Nothing on: what a session has before its agent is given the kind. */
export const NOTHING_IN_EFFECT: InEffect = {
	memory: false,
	skills: false,
	review: false,
	curator: false,
	interval: DEFAULT_INTERVAL,
	staleDays: DEFAULT_STALE_DAYS,
	archiveDays: DEFAULT_ARCHIVE_DAYS,
	curatorHours: DEFAULT_CURATOR_HOURS,
};

/** The in-effect values by session. */
const effects = new Map<string, InEffect>();

/** Records what is in effect for `session`. */
export function setInEffect(session: string, value: InEffect): void {
	effects.set(session, value);
}

/** What is in effect for `session`; nothing until its agent is given the kind with Use. */
export function inEffectOf(session: string): InEffect {
	return effects.get(session) ?? NOTHING_IN_EFFECT;
}
