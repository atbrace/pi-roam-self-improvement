// The plugin's texts people read: its ticks' labels and the end-of-turn review's notice in the transcript.

import { selfImprovementPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = selfImprovementPlugin.messages({
	en: {
		tickRead: "See the self-improvement switches and values",
		tickUse: "Write skills and memory, review after a run, curate skills",
		tickEdit: "Change the self-improvement switches and values",
		tickWrite: "Write a workspace's memory",
		tickReadMemory: "See a workspace's memory",
		// The end-of-turn review's notice in the transcript: its title, and one line per change it made.
		reviewTitle: "💾 Self-improvement review",
		reviewLabelWorkspace: "Workspace memory",
		reviewLabelDevice: "Device memory",
		reviewMemoryAdd: (label: string, preview: string) => `${label} ➕ ${preview}`,
		reviewMemoryPatch: (label: string, preview: string) => `${label} ✏️ ${preview}`,
		reviewMemoryRemove: (label: string, preview: string) => `${label} ➖ ${preview}`,
		reviewSkillCreated: (name: string) => `Skill '${name}' created`,
		reviewSkillPatched: (name: string) => `Skill '${name}' patched`,
		reviewSkillDeleted: (name: string) => `Skill '${name}' deleted`,
	},
});
