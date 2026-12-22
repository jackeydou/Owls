---
title: Connect Claude Code, Codex, Cursor, and Antigravity to Owlto
navTitle: Connect coding agents
description: Which agents can run the Router and the workers, how to install and connect each one, how to pick each thread's Router, and how model tiers and permissions work.
group: start
order: 2
updated: 2026-12-11
related: router-and-workers, quickstart, troubleshooting
footer: true
---

Owlto doesn't ship its own coding agent. The Router and the workers run in the agents you already use, with your own accounts.

## What each agent can do

| | Run workers | Run the Router |
| --- | --- | --- |
| Claude Code | Yes | Yes |
| Codex | Yes | Yes |
| Cursor | Yes | Yes |
| Antigravity | Yes | Yes |

One connected agent is enough: it can run both the Router and the workers.

## Install an agent

Install the agent and sign in once in Terminal. If an agent is already installed and signed in, skip this step.

**Claude Code**

```bash
curl -fsSL https://claude.ai/install.sh | bash
claude
```

Follow the prompts to sign in, then quit with `/exit`.

**Codex**

```bash
brew install --cask codex
codex
```

Sign in with your ChatGPT account. You can also sign in later from Owlto with **Sign in with ChatGPT**.

**Grok Build (formerly Cursor)**

```bash
curl -fsSL https://x.ai/cli/unified/install.sh | bash
agent login
```

**Antigravity**

Install the Antigravity CLI from [Google's Antigravity docs](https://antigravity.google/docs/cli/reference/), then run `agy` and sign in with your Google account.

These commands come from each vendor's own install instructions, which can change. If one fails, use the **Installation guide** link on the agent's tab in Owlto.

## Connect an agent in Owlto

1. Open **Settings** with `⌘,` and choose **Agents**.
2. Find the agent under **Coding agents**.
3. Click **Connect**.

When it works, the row shows the account you're signed in with. Owlto also reconnects your agents each time it starts, unless you clicked **Disconnect**.

To switch accounts, sign in with the other account in Terminal (`claude` for Claude Code, `agent login` for Grok Build, `agy` for Antigravity), then click **Reconnect**.

### How Owlto finds an agent

Owlto looks for each agent's command in your `PATH`, then in common install folders such as `~/.local/bin`, `/opt/homebrew/bin`, and `/usr/local/bin`. For Codex it also checks the copy inside the Codex and ChatGPT apps. Owlto reads the `PATH` it was launched with; it doesn't read your shell profile.

If the agent lives somewhere else, expand its row, click **Choose file** next to **Location**, and pick the executable: `claude`, `codex`, `agent` (or `grok`), or `agy`.

## Choose who runs the Router

Each thread picks its own Router. In a new thread, the bar under the message box shows the agent and model the Router will run on; click either to change it. Once you send the first message, the thread keeps that agent and model, and a new thread starts with your last pick.

If the picked agent isn't connected, a notice above the message box says so, for example **Connect Claude Code for the Router**.

The Router itself never edits files. Whichever agent runs it, it plans, dispatches workers, and reports. To change what it's told, use **Edit instructions** under **Router** in **Settings → Agents**. See [Router and workers](/docs/router-and-workers/).

## Set model tiers

**Model tiers** in **Settings → Agents** is an ordered list of agent, model, and reasoning effort, from **Hard** at the top to **Easy** at the bottom. The Router picks a tier for each task by how hard it is: the hardest tasks go to the top tiers, simpler ones further down. An agent can appear in more than one tier, for example a strong model on top and a fast one near the bottom. Drag rows to reorder them, and use **Add** for another tier.

A project can keep its own tiers: open the project's settings, choose **Coding agents**, and turn on **Set for this project**. To point one message at one agent, type `@` and pick it.

## Set permissions

Each agent's permission, in its row under **Coding agents**, decides what its workers may do before they have to ask you:

| Permission | What the worker can do |
| --- | --- |
| Read only | Reads files only. Makes no changes. |
| Approve for me | Edits project files. Safe steps beyond that are approved for you; it asks about the rest. |
| Full access | Works beyond the project. Still asks when needed. |

The permission is the most a worker on that agent gets: the Router can ask for less, never for more.
