# Contributing

Bug reports and pull requests are welcome. For a larger change, please open an issue first so we can agree on the
approach.

## Set up

You need Node.js 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format   # format and apply safe lint fixes
npm run check    # types, lint and plugin checks
npm test
```

The tests start their own Pi Roam server and use a stand-in model, so you don't need any other service or a model key.

## Find your way around

| File | What it holds |
| --- | --- |
| `contract.ts` | The settings and memory kinds, their defaults and limits, and the shapes other code can use |
| `server.ts` | Stored settings, and the memory of each workspace |
| `worker.ts` | What a session's agents get: tools, prompt sections and background work |
| `agent-tools.ts` | The settings tools: `make`, `config`, `switch` and `configure` |
| `skill-manage.ts`, `skill-file.ts`, `skills-section.ts` | The `skill_manage` tool, the `SKILL.md` format and the skills prompt section |
| `memory-tool.ts`, `memory.ts`, `memory-scope.ts`, `memory-section.ts` | The `memory` tool, edits and the device file, the session's workspace, and the memory prompt section |
| `background.ts` | The review, its prompt, and the curator's schedule |
| `curator.ts`, `sidecar.ts` | The rules for aging skills, and the `.curator.json` record |
| `effect.ts` | The settings in effect for a session |
| `review-notice.ts`, `review-notice-view.tsx`, `review-notice.module.css` | The review notice: collecting changes, and drawing them |
| `web.tsx`, `messages.ts` | The page's side of the plugin, and the texts people read |
| `plugin.ts` | The plugin's name, which prefixes every id |

## Before you open a pull request

- Run `npm run check` and `npm test`.
- Add a test for changed behaviour, and update `docs/` and `CHANGELOG.md` when users will notice it.
- Keep existing ids and stored shapes working. When a stored value changes shape, raise its version and add a migration.
- Never put a real token, private memory or conversation text in a test or an issue.

Pi Roam's [plugin guide](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/writing-plugins.md) explains how
plugins work.
