---
title: Troubleshooting Owlto
navTitle: Troubleshooting
description: Fixes for agents Owlto can't find, Router setup notices, workers that don't start or miss files, merge conflicts, pull request status that doesn't show, and update problems.
group: reference
order: 2
updated: 2026-12-11
related: connect-agents, projects-and-worktrees, review-and-merge
footer: true
---

## Find your problem

| What you see | Go to |
| --- | --- |
| "Claude Code was not found", "Codex was not found", "The Grok Build CLI (agent or grok) was not found", or Antigravity was not found | [An agent was not found](#an-agent-was-not-found) |
| An agent shows **Not signed in** | [An agent is not signed in](#an-agent-is-not-signed-in) |
| "Connect … for the Router" | [The Router is not set up](#the-router-is-not-set-up) |
| "Connect a coding agent to run workers" | [No agent can run workers](#no-agent-can-run-workers) |
| Workers wait instead of running | [Workers are queued or run one at a time](#workers-are-queued-or-run-one-at-a-time) |
| A worker can't find a file, a `.env`, or dependencies | [A worker is missing files](#a-worker-is-missing-files) |
| A worker's changes aren't in your checkout | [The changes aren't in my checkout](#the-changes-aren-t-in-my-checkout) |
| Git reports a conflict when you merge | [Merge conflicts between workers](#merge-conflicts-between-workers) |
| A worker's pull request status doesn't show | [Pull request status doesn't show](#pull-request-status-doesn-t-show) |
| Disk space is filling up under `~/Owlto/worktrees` | [Old worktrees take up space](#old-worktrees-take-up-space) |

## An agent was not found

Owlto searches your `PATH` and common install folders such as `~/.local/bin`, `/opt/homebrew/bin`, and `/usr/local/bin`. It doesn't read your shell profile, so a `PATH` change in `~/.zshrc` may not reach it.

1. In Terminal, check the agent is installed: `claude --version`, `codex --version`, `agent --version`, or `agy --version`.
2. Find where it is: `which claude` (or `codex`, `agent`, `agy`).
3. In **Settings → Agents**, expand the agent's row, click **Choose file** next to **Location**, and pick that file.
4. Click **Connect**.

## An agent is not signed in

- **Claude Code**: run `claude` in Terminal, sign in, quit with `/exit`, then click **Reconnect** in Owlto.
- **Codex**: click **Sign in with ChatGPT** in the Codex row, or run `codex` in Terminal and sign in.
- **Grok Build (formerly Cursor)**: run `agent login` in Terminal, then click **Reconnect**.
- **Antigravity**: run `agy` in Terminal and sign in with your Google account, then click **Reconnect**.

An agent that is connected but signed out can't take tasks.

## The Router is not set up

Each thread runs its Router on the agent picked in the bar under its message box. **Connect Claude Code for the Router** (or Codex, Cursor, Antigravity) means that agent isn't connected. Connect it in **Settings → Agents**, or start a new thread and pick another agent. See [Connect coding agents](/docs/connect-agents/#choose-who-runs-the-router).

## No agent can run workers

"Connect a coding agent to run workers" means no worker agent is connected. Connect Claude Code, Codex, Cursor, or Antigravity in **Settings → Agents**. If a project sets its own model tiers, at least one agent in them must be connected.

## Workers are queued or run one at a time

- At most 4 workers run at once. Others wait in a queue and start as slots free up.
- Code-editing workers share the project folder, and so run one at a time, when the project isn't a git repository, has no commits yet, or **Run code-editing workers side by side** is off. Make an initial commit, or turn the setting back on in **Settings → Agents → Workspace**.

## A worker is missing files

Worktrees contain committed files only. Uncommitted changes, ignored files such as `.env`, and dependencies such as `node_modules` are not copied.

- Commit the files the worker needs, or
- tell the worker in your request how to set up (for example, "run pnpm install first; copy .env.example to .env"), or
- ask the Router to run the task in your checkout if it really needs your uncommitted work.

Project **Instructions** are a good place for setup steps every worker should follow.

## The changes aren't in my checkout

That's by design. Each code-editing worker commits to its own `owlto/w_…` branch. Merge the branch, or open a pull request. See [Review and merge worker results](/docs/review-and-merge/).

## Merge conflicts between workers

Separate branches don't prevent two workers from changing the same lines. Resolve the conflict in your editor, or ask the Router for a worker to resolve it. To avoid it, split work so tasks touch different files, or have the second task start from the first worker's branch.

## Pull request status doesn't show

- Connect GitHub in **Settings → Developer Tools → GitHub**. With the Owlto GitHub app, install it on the repository too.
- The project's remote must be on github.com.
- Only PRs from your workers' branches, or linked in their reports, are followed.

## Old worktrees take up space

Worktrees are removed when you remove a worker or delete its thread, not when a worker finishes. Remove finished workers, and use **Discard** on entries under **Kept worktrees** you no longer need. Discarding deletes uncommitted work in that worktree.

## Still stuck?

Choose **Help → Report an Issue…** in Owlto, or [open an issue on GitHub](https://github.com/jackeydou/Owls/issues). Issues are public: don't include passwords, tokens, private code, or other personal data.
