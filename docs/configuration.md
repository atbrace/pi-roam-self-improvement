# Configuration

This page covers the switches and values, where they apply, and how to change them.

## Where settings apply

The plugin starts with one set of settings at Global, named **Self-improvement**, which applies to every session. A
project or a session can have its own set. The nearest one wins as a whole: sets are not merged.

## Switches

All switches are on by default.

| Switch | When it is off |
| --- | --- |
| `memory` | Agents lose the `memory` tool, and memory leaves their prompt. Saved notes are kept. |
| `skills` | Agents lose the `skill_manage` tool and its instructions. Existing skills stay and are still listed. |
| `review` | No reviews run, so they use no tokens. |
| `curator` | No skills are marked stale or archived. |
| `manage` | Agents lose the settings tools below. |

- A review still runs, and uses tokens, when `memory` and `skills` are both off. Switch off `review` too.
- Be careful with `manage`. There is no settings page yet, so agents that work under those settings can't switch it back
  on.

## Values

| Value | Default | Range | What it sets |
| --- | --- | --- | --- |
| `interval` | 5 | 1–50 | Answered runs of a conversation between two reviews |
| `staleDays` | 14 | 1–365 | Days without a change before a skill is marked stale |
| `archiveDays` | 30 | 2–3650 | Days without a change before a skill is archived |
| `curatorHours` | 168 (a week) | 1–8760 | Hours between two curator passes |

`archiveDays` can't be lower than `staleDays`. If it would be, it is raised to match.

## Change the settings

Ask an agent, or have it call the tools in the code mode namespace `pi_roam_self_improvement__tools`:

| Tool | Arguments | What it does |
| --- | --- | --- |
| `config` | `thing` | Reads the switches that are off, and the values |
| `switch` | `thing`, `tool`, `on` | Turns one switch on or off |
| `configure` | `thing` and any of the values | Changes the values given and keeps the others |
| `make` | optional `workspace`, `disabled` and values | Makes a set for a place, or for the session when `workspace` is left out |

`thing` is the id of a set of settings. This finds the one in effect at the session, switches off the review and makes the
curator wait longer:

```ts
const sets = await tools.pi__things__workspace__things({ kind: "pi_roam_self_improvement__tools" });
const { thing } = sets.find((row) => row.inEffect);

await tools.pi_roam_self_improvement__tools__switch({ thing, tool: "review", on: false });
await tools.pi_roam_self_improvement__tools__configure({ thing, staleDays: 30, archiveDays: 90 });
```

If those settings live at Global, the change applies everywhere they are in effect. To change one place only, give it its
own set. What you leave out is copied from the settings in effect there, while `disabled` replaces the whole list of
switches that are off:

```ts
// `workspace` is an id from pi__things__workspace__workspaces.
await tools.pi_roam_self_improvement__tools__make({ workspace, disabled: ["review"], interval: 10 });
```

## Permissions

- Agents need the Admin role to make or change settings. A session's agents don't normally have it, not even in their own
  session. They can ask you for it with `pi__things__workspace__ask_elevation`, and you choose how long it lasts.
- People need the Editor role. Until there is a settings page, they make changes through an agent.
- Anyone who can view the settings can read them.
