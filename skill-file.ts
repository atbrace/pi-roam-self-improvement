// A `SKILL.md` as the prompt plugin reads it and as `skill_manage` writes it: the frontmatter's `name`,
// `description` and `disable-model-invocation`, and the body. The prompt plugin's reader reads only the part of YAML
// these files use (top-level `key: value` lines, plain, quoted or block values), and so does this one; plugins have no
// YAML library.

/** What a skill file says: its frontmatter's fields and its body. */
export type SkillFile = {
	readonly name: string | undefined;
	readonly description: string | undefined;
	readonly disableModelInvocation: boolean;
	readonly body: string;
};

/** YAML's words for true (as the prompt plugin reads them). */
const TRUE: ReadonlySet<string> = new Set(["true", "True", "TRUE"]);

/** `text`, a `SKILL.md`'s whole text, as pi reads it. */
export function skillFile(text: string): SkillFile {
	const { fields, body } = frontmatterOf(text);
	return {
		name: nonEmpty(fields.get("name")),
		description: nonEmpty(fields.get("description")),
		disableModelInvocation: TRUE.has(fields.get("disable-model-invocation") ?? ""),
		body,
	};
}

/** The whole text of a skill file: frontmatter then `body`; `description` is written as a YAML double-quoted scalar. */
export function skillText(name: string, description: string, body: string, disableModelInvocation = false): string {
	const lines = ["---", `name: ${name}`, `description: ${JSON.stringify(description)}`];
	if (disableModelInvocation) lines.push("disable-model-invocation: true");
	lines.push("---", "", body.trim(), "");
	return lines.join("\n");
}

/** A file's frontmatter fields and its body. */
export type Frontmatter = { readonly fields: ReadonlyMap<string, string>; readonly body: string };

/** `text` split into its frontmatter's fields and its body (as the prompt plugin's `frontmatterOf`). */
export function frontmatterOf(text: string): Frontmatter {
	const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const end = normalized.startsWith("---") ? normalized.indexOf("\n---", 3) : -1;
	if (end === -1) return { fields: NO_FIELDS, body: normalized };
	return { fields: fieldsOf(normalized.slice(4, end)), body: normalized.slice(end + 4).trim() };
}

/** The fields of a file without frontmatter. */
const NO_FIELDS: ReadonlyMap<string, string> = new Map();

/** `value` unless it is blank: pi takes a field of only spaces as none. */
export function nonEmpty(value: string | undefined): string | undefined {
	return value === undefined || value.trim() === "" ? undefined : value;
}

/** A top-level key and the rest of its line. */
const KEY_LINE = /^([A-Za-z0-9_-]+):(?:[ \t]+(.*))?$/;

/** The top-level fields of frontmatter `yaml`, each its value as text. */
function fieldsOf(yaml: string): ReadonlyMap<string, string> {
	const fields = new Map<string, string>();
	const lines = yaml.split("\n");
	for (let at = 0; at < lines.length; at++) {
		const key = KEY_LINE.exec(lines[at]!);
		if (key === null) continue;
		// The lines under it: blank or indented.
		const under: string[] = [];
		while (at + 1 < lines.length && /^(\s|$)/.test(lines[at + 1]!)) under.push(lines[++at]!);
		fields.set(key[1]!, fieldValue((key[2] ?? "").trim(), under));
	}
	return fields;
}

/** A field's value as text: `first` the rest of its key's line, `under` the lines under it. */
function fieldValue(first: string, under: readonly string[]): string {
	if (/^[|>][+-]?\d*$/.test(first)) return block(first.startsWith("|"), under);
	const whole = [first, ...under.map((line) => line.trim())].filter((part) => part !== "").join(" ");
	if (whole.startsWith('"')) return doubleQuoted(whole);
	if (whole.startsWith("'")) return whole.slice(1, closingQuote(whole)).replaceAll("''", "'");
	return whole.replace(/\s+#.*$/, "");
}

/** A block value's text: its lines less their common indent, kept (`literal`, `|`) or folded with spaces (`>`). */
function block(literal: boolean, under: readonly string[]): string {
	const indents = under.filter((line) => line.trim() !== "").map((line) => /^\s*/.exec(line)![0].length);
	const indent = Math.min(...indents);
	const lines = under.map((line) => line.slice(indent));
	return (literal ? lines.join("\n") : lines.map((line) => (line === "" ? "\n" : line)).join(" ")).trim();
}

/** A double-quoted value's text, up to its closing quote, its escapes read as JSON reads them. */
function doubleQuoted(whole: string): string {
	let at = 1;
	while (at < whole.length && whole[at] !== '"') at += whole[at] === "\\" ? 2 : 1;
	const inner = whole.slice(1, at);
	try {
		return JSON.parse(`"${inner}"`);
	} catch {
		return inner;
	}
}

/** Where a single-quoted value's closing quote is (a doubled one is a quote inside it); its end when it has none. */
function closingQuote(whole: string): number {
	let at = 1;
	while (at < whole.length && !(whole[at] === "'" && whole[at + 1] !== "'")) at += whole[at] === "'" ? 2 : 1;
	return at;
}
