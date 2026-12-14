---
title: 协调者与 Worker 如何分工
navTitle: 协调者与 Worker
description: 协调者做什么、从不做什么，Worker 是什么，哪些智能体能担任哪个角色，Owlto 如何为每个任务选择智能体和模型，以及适用的权限。
group: concepts
order: 1
updated: 2026-12-11
related: connect-agents, projects-and-worktrees, steer-workers
footer: true
---

Owlto 有两种角色。**协调者**（英文界面为 Router）是和你对话的那一个，**Worker** 负责干活。把两者分开，你就能在多个智能体改代码的同时，只读一段对话。

## 协调者

协调者把你的需求拆成任务，把每个任务交给一个 Worker，跟踪它们，并汇总结果。它可以：

- 派发任务给 Worker，并选择项目、模型梯队、权限和起始分支
- 列出对话中的 Worker，给某个 Worker 发消息，或停止某个 Worker
- 开启记忆功能时，跨对话记住信息并搜索这些记忆
- 创建和管理自动化任务

协调者从不亲自干活。无论用哪个 agent 运行，它都没有修改文件或运行命令的工具，也不能替你批准请求。

协调者可以运行在 Claude Code、Codex、Cursor 或 Antigravity 中。每个对话在输入框下方那一栏自己选，对话开始后就固定下来。见[连接编程智能体](/docs/connect-agents/#选择由谁运行协调者)。

Worker 在后台运行。派发之后，协调者会告诉你启动了什么，然后结束这一轮。某个 Worker 完成后，协调者阅读它的汇报，再决定派发下一步还是向你汇报。

## Worker

一个 Worker 就是在你 Mac 上某个编程智能体（Claude Code、Codex、Cursor 或 Antigravity）里运行的一个任务。每个 Worker 都有：

- 自己的对话，你可以打开并回复
- 一个文件夹：自己的 git worktree（位于 `owlto/w_…` 分支），或者项目文件夹本身（见[项目、Workspace 与 worktree](/docs/projects-and-worktrees/)）
- 一种权限：只读、替我批准或完全访问
- 完成时写的汇报，包括它提交到的分支

同一段对话里的 Worker 可以在不同项目中工作。后续 Worker 可以从前一个 Worker 的分支开始。

## 如何为 Worker 选择智能体和模型

对每个任务，协调者会挑一档**模型梯队**：从**设置 → Agents** 的**模型梯队**里，或项目单独设置的梯队里，选一行 agent、模型和思考强度。越难的任务用越靠上的档。协调者没有指定时，用第一档已连接的 agent。

- 如果你用 `@` 选了 agent，只会用这些 agent 所在的档。
- Worker 的权限是协调者申请的权限，但不超过该 agent 在**设置 → Agents** 里的权限。

想影响它的选择，可以直接在需求里说明（“测试交给 Claude Code”），输入 `@` 选一个 agent，或者调整梯队顺序。见[连接编程智能体](/docs/connect-agents/#设置模型梯队)。

## 角色对比

| | 协调者 | Worker |
| --- | --- | --- |
| 你和谁对话 | 一直是它 | 打开它或用 `@` 提到它时 |
| 修改文件、运行命令 | 从不 | 可以，在权限范围内 |
| 运行在 | Claude Code、Codex、Cursor 或 Antigravity | Claude Code、Codex、Cursor 或 Antigravity |
| 批准 | 不能替你批准任何操作 | 操作超出权限时会请你批准 |
| 产出 | 计划和汇总 | 分支上的提交，以及一份汇报 |
