# Memory, reviews and the curator

This page explains what the plugin stores, what a review does, and how the agent's skills age.

## Memory

Each fact belongs in one of two scopes:

| | `workspace` (default) | `device` |
| --- | --- | --- |
| For | A workspace's conventions, paths and lessons | Facts about one machine, such as missing tools |
| Stored | In Pi, one memory per workspace | On the machine, in `~/.config/pi/memory/MEMORY.md` |
| Seen by | Everyone with a role in the workspace, and its agents | Agents that work on that machine with that home folder |
| Limit | 2,200 characters | 1,375 characters |

The workspace is the one the session is in. Sessions outside any workspace share the memory at Global.

**Limits.** An edit that would go over the limit is refused, and the agent gets the current notes so it can shorten or
remove some. Nothing is dropped silently.

**When changes show up.** Memory is part of the agent's prompt. Once a conversation has notes in its prompt, it normally
keeps that copy, so later changes appear in new conversations.

**Edit it yourself.** You can edit the device file in any text editor. Notes are separated by a line holding only `§`.
There is no page for workspace memory yet, so ask an agent to show or change it.

Don't store secrets in either scope.

## Reviews

After every 5 answered runs of a conversation (the `interval` value), the plugin makes a copy of the conversation in the
background and asks it what is worth saving. The review uses the same `memory` and `skill_manage` tools and adds nothing
to your conversation except a notice, for example:

> 💾 Self-improvement review: Workspace memory ➕ This project uses pnpm · Skill 'release' patched

If the review saved nothing, there is no notice. Subagents' conversations are not reviewed.

## Skills

The agent's skills are ordinary skill files, `.pi/skills/<name>/SKILL.md`, in the folder the session works in. Every
session working in that folder can use them, along with the skills you wrote.

`skill_manage` can patch or delete any skill in that folder, including yours, unless it is pinned. Deleting removes the
skill's folder for good, so keep skills you care about in version control.

## The curator

The curator ages only the skills that `skill_manage` created. It never ages hand-written ones.

| State | When | What happens |
| --- | --- | --- |
| `active` | Changed in the last 14 days (`staleDays`) | Nothing |
| `stale` | No change for more than 14 days | Only the record changes. The skill still works, and a change makes it active again. |
| `archived` | No change for more than 30 days (`archiveDays`) | The folder moves to `.pi/skills/.archive/<name>-<time>/`, and agents no longer see it. |

**Only changes count, not use.** A skill that agents read every day but nobody edits is still archived. Pin the ones you
rely on.

The curator starts with a conversation's first answered run, waits a week (`curatorHours`), and then runs once a week. A
new skill is therefore never archived right away.

### Pin a skill

The curator keeps its record in `.pi/skills/.curator.json`. Add `"pinned": true` to the skill's entry:

```json
{
  "version": 1,
  "skills": {
    "release": {
      "createdBy": "agent",
      "pinned": true,
      "state": "active",
      "createdAt": 1767225600000,
      "lastActivityAt": 1767225600000
    }
  }
}
```

A pinned skill is never aged, and `skill_manage` refuses to delete it. Agents can still patch it. Remove the line to unpin
it.

Keep the file valid JSON. If it can't be read, the curator leaves every skill alone, but pins don't stop a delete until
it is fixed. Only skills made by `skill_manage` can be pinned. An entry without `"createdBy": "agent"` is ignored.

### Restore an archived skill

Move the folder back and drop the time from its name:

```sh
mv .pi/skills/.archive/release-1767225600000 .pi/skills/release
```

Its record still says `archived`, so the curator won't touch it again. To have it age as before, set `"state"` to
`"active"` and save a change to its `SKILL.md`. Without that change, the next pass archives it again.
