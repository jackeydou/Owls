---
title: 在 Owlto 中连接 Claude Code、Codex、Cursor 和 Antigravity
navTitle: 连接编程智能体
description: 哪些智能体能运行协调者和 Worker，如何安装并连接每个智能体，如何为每个对话选协调者，以及模型梯队和权限怎么用。
group: start
order: 2
updated: 2026-12-11
related: router-and-workers, quickstart, troubleshooting
footer: true
---

Owlto 不自带编程智能体。协调者（Router）和 Worker 都运行在你已经在用的智能体里，使用你自己的账号。

## 每个智能体能做什么

| | 运行 Worker | 运行协调者 |
| --- | --- | --- |
| Claude Code | 可以 | 可以 |
| Codex | 可以 | 可以 |
| Cursor | 可以 | 可以 |
| Antigravity | 可以 | 可以 |

连接一个智能体就够了：它可以同时运行协调者和 Worker。

## 安装智能体

安装智能体，并在终端里登录一次。如果已经安装并登录，可以跳过这一步。

**Claude Code**

```bash
curl -fsSL https://claude.ai/install.sh | bash
claude
```

按提示登录，然后输入 `/exit` 退出。

**Codex**

```bash
brew install --cask codex
codex
```

用 ChatGPT 账号登录。也可以稍后在 Owlto 里点击**使用 ChatGPT 登录**。

**Grok Build（原 Cursor）**

```bash
curl -fsSL https://x.ai/cli/unified/install.sh | bash
agent login
```

**Antigravity**

按照 [Google 的 Antigravity 文档](https://antigravity.google/docs/cli/reference/)安装 Antigravity CLI，然后运行 `agy`，用 Google 账号登录。

这些命令来自各厂商自己的安装说明，可能会变化。如果某条命令失败，请使用 Owlto 中该智能体那一行的**查看安装说明**链接。

## 在 Owlto 中连接智能体

1. 按 `⌘,` 打开**设置**，选择 **Agents**。
2. 在**编码 Agent** 里找到这个智能体。
3. 点击**连接**。

连接成功后，这一行会显示你当前登录的账号。Owlto 每次启动都会自动重新连接智能体，除非你点过**断开连接**。

要切换账号，先在终端里用另一个账号登录（Claude Code 运行 `claude`，Grok Build 运行 `agent login`，Antigravity 运行 `agy`），再点击**重新连接**。

### Owlto 如何找到智能体

Owlto 先在 `PATH` 里查找每个智能体的命令，再查找常见安装目录，例如 `~/.local/bin`、`/opt/homebrew/bin` 和 `/usr/local/bin`。对于 Codex，还会检查 Codex 和 ChatGPT 应用内附带的版本。Owlto 使用它启动时拿到的 `PATH`，不会读取你的 shell 配置文件。

如果智能体装在别处，展开它那一行，点击**位置**旁边的**选择文件**，选中可执行文件：`claude`、`codex`、`agent`（或 `grok`）或 `agy`。

## 选择由谁运行协调者

每个对话自己选协调者。新对话的输入框下方有一栏，显示协调者将使用的 agent 和模型，点一下就能换。发出第一条消息后，这个对话就固定使用这个 agent 和模型；下一个新对话默认沿用你上次的选择。

如果选中的 agent 没有连接，输入框上方会提示，例如**为协调者连接 Claude Code**。

无论用哪个 agent，协调者都不会自己改文件，只负责规划、派发 Worker 和汇报。想改它的提示词，在**设置 → Agents** 的**协调者**里点**编辑提示词**。见[协调者与 Worker](/docs/router-and-workers/)。

## 设置模型梯队

**设置 → Agents** 里的**模型梯队**是一份按顺序排列的 agent、模型和思考强度，从上面的**难**排到下面的**易**。协调者按任务难度为每个任务挑一档：越难的任务用越靠上的档。同一个 agent 可以出现在多档里，比如强模型放最上面，快模型放靠下。拖动可以调整顺序，点**添加**可以再加一档。

项目可以有自己的梯队：打开项目设置，进入**编码 Agent**，打开**单独设置**。想让某条消息只用某个 agent，输入 `@` 选它即可。

## 设置权限

每个智能体的权限在**编码 Agent** 里它那一行设置，决定它的 Worker 在需要问你之前能做什么：

| 权限 | Worker 能做什么 |
| --- | --- |
| 只读 | 只读取文件，不做任何修改。 |
| 替我批准 | 可编辑项目文件；超出范围的安全操作会自动批准，其余先询问你。 |
| 完全访问 | 可在项目外操作，必要时仍会询问。 |

这个权限是该智能体上 Worker 能拿到的上限：协调者可以申请更低的权限，但不能更高。
