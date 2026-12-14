---
title: How the Router and workers divide the work
navTitle: Router and workers
description: What the Router does and never does, what a worker is, which agents can fill each role, how Owlto picks an agent and model for each task, and the permissions that apply.
group: concepts
order: 1
updated: 2026-12-11
related: connect-agents, projects-and-worktrees, steer-workers
footer: true
---

Owlto has two roles. The **Router** is the one you talk to. **Workers** do the work. Keeping them separate means you can read one conversation while several agents change code.

## The Router

The Router turns your request into tasks, sends each task to a worker, keeps track of them, and sums up the results. It can:

- dispatch a task to a worker, choosing the project, model tier, permission, and starting branch
- list the workers in the thread, message one, or stop one
- remember things across threads and search that memory, when memory is turned on
- create and manage automations

The Router never does the work itself. It has no tools to edit files or run commands, whichever engine runs it, and it can't approve requests on your behalf.

The Router runs in Claude Code, Codex, Cursor, or Antigravity. Each thread picks its own in the bar under the message box, and keeps it once the thread starts. See [Connect coding agents](/docs/connect-agents/#choose-who-runs-the-router).

Workers run in the background. After dispatching, the Router tells you what it started and ends its turn. When a worker finishes, the Router reads its report and either dispatches the next step or reports to you.

## Workers

A worker is one task running in one coding agent on your Mac: Claude Code, Codex, Cursor, or Antigravity. Each worker has:

- its own conversation, which you can open and reply to
- a folder: its own git worktree on an `owlto/w_…` branch, or the project folder itself (see [Projects, Workspace, and worktrees](/docs/projects-and-worktrees/))
- a permission: read only, approve for me, or full access
- a report it writes when it finishes, including the branch it committed to

Workers in the same thread can work in different projects. A follow-up worker can start from the branch of the worker before it.

## How a worker's agent and model are chosen

For each task, the Router picks a **model tier**: a row of agent, model, and effort from **Model tiers** in **Settings → Agents**, or from the project's own tiers when it sets them. Harder tasks get tiers nearer the top. If the Router names no tier, the first tier whose agent is connected runs the task.

- If you picked agents with `@`, only tiers on those agents are used.
- The worker's permission is what the Router asked for, up to the agent's own permission in **Settings → Agents**.

To steer it, say so in your request ("use Claude Code for the tests"), type `@` and pick an agent, or reorder the tiers. See [Connect coding agents](/docs/connect-agents/#set-model-tiers).

## Roles at a glance

| | Router | Worker |
| --- | --- | --- |
| Who you talk to | Always | When you open it or mention it with `@` |
| Edits files and runs commands | Never | Yes, within its permission |
| Runs in | Claude Code, Codex, Cursor, or Antigravity | Claude Code, Codex, Cursor, or Antigravity |
| Approvals | Can't approve anything for you | Asks you when an action goes beyond its permission |
| Output | Plans and summaries | Commits on its branch, and a report |
