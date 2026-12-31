// The agent skills prompt section (`agent_skills`, tagged): what `skill_manage` is for and when to write a skill. Its
// text is fixed, so it adds no system entry at a request while the thing stays in effect.

import { section } from "@earendil-works/pi-roam/v1/worker";

/** The text. */
export const SKILLS_TEXT =
	"You have a skill_manage tool for writing skills of your own: a SKILL.md in this session folder's " +
	".pi/skills/<name>/ that lists with the person's skills from your next request on. Write one when you worked " +
	"out a procedure you will need again, hit a pitfall worth remembering, or found the command that fixed " +
	"something; patch the skill you used when it was wrong or incomplete; delete one that misled you. Not for " +
	"one-off answers or facts about this conversation. Keep the description one line saying when to use it, and the " +
	"body the steps and how to check it worked.";

/** The section. */
export function skillsSection() {
	return section("agent_skills", () => SKILLS_TEXT);
}
