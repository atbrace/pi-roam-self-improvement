# Changelog

## [0.5.0]

First public release, as `pi-roam-self-improvement`.

### Changed

- The plugin was named `agent-skills` before. Its ids start with the new name, so settings and workspace memory made
  under the old name are not carried over. The device memory file and the skills in `.pi/skills/` are kept.
- The settings tools are in the namespace `pi_roam_self_improvement__tools`.

### Added

- A new README, a [configuration guide](docs/configuration.md), a guide to
  [memory, reviews and the curator](docs/memory-and-curator.md), a contributing guide and the MIT license.
- Workspace memory: one memory per workspace, up to 2,200 characters, shared by everyone with a role there. Pi makes it
  when a session first needs it.
- A `scope` for the `memory` tool: `workspace` (the default) or `device`, the file on this machine, now up to 1,375
  characters. The prompt shows both, and review notices name the scope.

## [0.4.0]

### Removed

- The user profile (`USER.md`) and the `memory` tool's `target` argument. Several people can share an agent in Pi, so a
  profile of one user doesn't fit. Memory is only `MEMORY.md` now.

## [0.3.0]

### Added

- A notice in the transcript when a review changed something. It names the skills that were created, patched or deleted,
  and previews the memory entries that were added, patched or removed.

## [0.2.0]

### Added

- The `memory` tool, and memory in the agent's prompt. Notes are kept in `~/.config/pi/memory/`.
- The curator, which marks unchanged skills stale and later moves them to `.pi/skills/.archive/`. It never deletes a
  skill, and it leaves pinned and hand-written ones alone.
- Reviews cover memory as well as skills.
- `skill_manage` refuses to delete a pinned skill.

## [0.1.0]

### Added

- The `skill_manage` tool, which creates, patches and deletes skills in the session folder's `.pi/skills/`.
- A review at the end of a run, in a background copy of the conversation.
- Settings with switches and the review interval.
