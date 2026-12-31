# Self-improvement

Let your [Pi Roam](https://pi.dev/roam) agents learn as they work. An agent writes its own skills, keeps notes about the
workspace and the machine, and looks back every few runs to save what is worth keeping.

- **Writes its own skills.** When an agent works out a procedure or hits a pitfall, it saves a skill in the session's
  folder and finds it again next time.
- **Remembers in two places.** Workspace memory is shared by everyone who works in the workspace. Device memory holds
  facts about one machine.
- **Reviews what it learned.** After every 5 answered runs, a copy of the conversation is reviewed in the background. If
  the review changed anything, a notice in the transcript says what.
- **Tidies up after itself.** A curator archives the agent's skills that nobody has changed for a month. It never deletes
  them, and it leaves pinned and hand-written skills alone.

## Install

You need Pi Roam 1.12 or newer.

```sh
pi-roam plugin install https://github.com/atbrace/pi-roam-self-improvement
```

Or use **Add plugin** on Pi's Plugins page with the same address.

## What changes when you install it

Everything is on by default, in every session:

- **Reviews use model tokens.** One runs after every 5 answered runs of a conversation.
- **Skills are files in your project.** They go to `.pi/skills/` in the folder the session works in. In a git repository,
  decide whether to commit or ignore them.
- **Workspace memory is shared.** Everyone with a role in the workspace can read it, and agents working there see it in
  their prompt.
- **Device memory is a plain file**, `~/.config/pi/memory/MEMORY.md`. Agents in every workspace that use that machine and
  home folder see it.

Don't put passwords, tokens or other secrets in memory or skills. You can [switch off](#settings) any part.

## Use it

There is nothing to set up. Agents save things on their own, and you can ask them to:

> Remember that this project uses pnpm.

> Write a skill for how we just did that release.

Agents have two tools for this:

| Tool | What it does |
| --- | --- |
| `skill_manage` | Creates, patches or deletes a skill in `.pi/skills/<name>/SKILL.md` |
| `memory` | Adds, patches or removes notes, in the `workspace` scope (the default) or the `device` scope |

```ts
await tools.memory({ action: "add", content: "This project uses pnpm, not npm." });
await tools.memory({ scope: "device", action: "add", content: "ffmpeg is in /opt/ffmpeg/bin." });
```

To protect a skill from the curator, [pin it](docs/memory-and-curator.md#pin-a-skill).

## Settings

There is no settings page yet. Ask an agent to change a setting, for example "switch off the self-improvement review". It
uses the tools in the code mode namespace `pi_roam_self_improvement__tools`: `make`, `config`, `switch` and `configure`.
The agent needs the Admin role where the settings live, and can ask you for it.

| Switch | What it controls |
| --- | --- |
| `memory` | The `memory` tool, and memory in the prompt |
| `skills` | The `skill_manage` tool and its instructions |
| `review` | The review after a run |
| `curator` | The archiving of old skills |
| `manage` | The four settings tools |

| Value | Default | What it sets |
| --- | --- | --- |
| `interval` | 5 | Answered runs between two reviews |
| `staleDays` | 14 | Days without a change before a skill is marked stale |
| `archiveDays` | 30 | Days without a change before a skill is archived |
| `curatorHours` | 168 | Hours between two curator passes |

[Configuration](docs/configuration.md) has examples and explains how to use different settings in one workspace.

## Learn more

- [Configuration](docs/configuration.md): switches, values, permissions and the settings tools
- [Memory, reviews and the curator](docs/memory-and-curator.md): what is stored where, and how skills age
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

Found a bug or missing something? [Open an issue](https://github.com/atbrace/pi-roam-self-improvement/issues).

## License

[MIT](LICENSE)
