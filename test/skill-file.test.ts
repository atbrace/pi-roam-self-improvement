// The skill file as skill_manage writes it and the prompt plugin reads it: frontmatter fields and body round-trip,
// quoted descriptions with escapes survive, and a file without frontmatter has no description (and so is not a skill).
import assert from "node:assert/strict";
import { it } from "node:test";
import { SKILL_NAME_PATTERN } from "../contract.ts";
import { skillFile, skillText } from "../skill-file.ts";

it("round-trips a skill written by skillText as the prompt plugin reads it", () => {
	const text = skillText("deploy-checks", 'Run before deploying: "smoke" tests & more', "## Steps\n\n1. Run tests.\n");
	const parsed = skillFile(text);
	assert.equal(parsed.name, "deploy-checks");
	assert.equal(parsed.description, 'Run before deploying: "smoke" tests & more');
	assert.equal(parsed.body, "## Steps\n\n1. Run tests.");
	assert.equal(parsed.disableModelInvocation, false);
});

it("reads a plain unquoted description and a block body", () => {
	const parsed = skillFile("---\nname: x\ndescription: When to use\n---\nbody here\n");
	assert.deepEqual([parsed.name, parsed.description, parsed.body], ["x", "When to use", "body here"]);
});

it("takes no description from a file without frontmatter", () => {
	assert.equal(skillFile("# Just notes\n").description, undefined);
});

it("accepts kebab-case names only", () => {
	const pattern = new RegExp(SKILL_NAME_PATTERN);
	for (const good of ["deploy", "deploy-checks", "a1-b2"]) assert.ok(pattern.test(good), good);
	for (const bad of ["Deploy", "deploy_checks", "deploy-checks-", "-x", "a/b", "..", "a b"]) {
		assert.ok(!pattern.test(bad), bad);
	}
});
