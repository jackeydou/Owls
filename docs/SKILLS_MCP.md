# Skills & MCP for coding agents

Settings → Agents → Skills & MCP lets the user add their own skills and MCP
servers and choose, per item, which connected coding agent's workers get it.
Items go to workers only, not to the Router.

## Data

- `settings.toolkit` (`packages/owlto-sdk/src/shared/toolkit.ts`) holds the
  items. `agents` is `'all'` (every agent, including ones connected later) or a
  sorted provider list. Only the `toolkit-*` IPC changes it; it is left out of
  `settingsUpdateSchema`.
- Added skills are copied into `<dataRoot>/skills/<name>` (no `.git`,
  `node_modules`, or symlinks; at most 1000 files / 50 MB).
- MCP environment variable and header values are encrypted in one RouterStore
  credential row (`toolkit-mcp`). Settings keep only their names.

## How each agent gets them

`Toolkit.rebuild()` (`packages/owlto-sdk/src/core/toolkit/service.ts`) runs at
startup, on every toolkit change, and when an agent connects.
`Toolkit.forAgent(provider)` is what a worker turn starts with.

| Agent | Skills | MCP servers |
| --- | --- | --- |
| Claude Code | plugin `<dataRoot>/agent-kits/claude-code` passed as `plugins: [{ type: 'local' }]` (skills appear as `owlto:<name>`) | `mcpServers` in `query()` |
| Codex | `skills/extraRoots/set` with `<dataRoot>/agent-kits/codex/skills` | thread `config` `mcp_servers.<name>` on start and resume |
| Grok Build | marked copies in `~/.grok/skills` | ACP `session/new` `mcpServers` (stdio; http only with `mcpCapabilities.http`) |
| Antigravity | marked copies in `~/.gemini/config/skills` | ACP `session/new` `mcpServers` |

Home folder copies carry a `.owlto-toolkit.json` marker. Owlto only removes or
replaces folders with that marker, never a folder the user put there, and only
writes them for connected agents. Because these folders are global, the user
also sees these skills when running `grok` or `agy` outside Owlto.

The name `owlto` is reserved for Owlto's own MCP server.

## Built-in skills

Owlto also ships skills of its own, given to every agent (not per-agent) while the
feature that owns them is on. `Toolkit`'s `builtinSkills()` lists them from the
settings; each rebuild writes them to `<dataRoot>/builtin-skills/<name>` and adds them
to every agent's kit and marked home copies, so turning the feature off removes them
from `~/.grok/skills` and `~/.gemini/config/skills` too. Their names are reserved for
user skills. Today there is one: `owlto-workflows`
(`packages/owlto-sdk/src/core/workflows/skill.ts`), on with Settings → Features →
Reusable flows. A rebuild also runs when that switch changes.

## Not built yet

Import from an agent's existing config, "already has it" detection, adding a
skill from a GitHub link, and live MCP status in the table.
