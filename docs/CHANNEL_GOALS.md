# Channel goals

A channel can hold several goals. Each goal has completion criteria and a list of tasks.
The channel's agent drafts them from the channel instructions and the conversation, the
user reviews and starts a goal, and the agent then works the tasks on its own.

## Code

- Shared types and limits: `packages/owlto-sdk/src/shared/goals.ts`.
- Store (`goals` table, JSON `value`): `packages/owlto-sdk/src/core/goals/store.ts`.
- Rules and the regular check: `packages/owlto-sdk/src/core/goals/service.ts`.
- Agent tools `upsert_goal`, `upsert_task`, `delete_goal`, `delete_task`:
  `packages/owlto-sdk/src/core/goals/tools.ts`. Channel threads get them with the
  `<goals>` block (`core/goals/render.ts`), which is re-sent whenever it changes.
- RPC `goals-list`, `goals-act` and the `owlto:goals-changed` event: `core/app/rpc.ts`,
  `core/app/host.ts`, `client/owlto-api.ts`.
- Renderer: `apps/owlto-client/src/renderer/src/goals/`.

## Lifecycle

- `draft`: the agent edits freely. The user's Start moves it to `active`.
- `active`: the agent's new tasks and deletions become proposals that the user accepts or
  rejects. Deleting an active goal also needs the user's OK. A proposed task never starts.
- Wakes: the user's Start, Resume, Reopen, a finished user task, an accepted proposal, and
  the regular check. Owlto looks at active goals at the interval the user picks in
  Settings → Features → Goals (`goalCheckMinutes`, default every hour). A check wakes the
  goal's thread only when a task is ready and none is running; looking costs no tokens.
- If the goal's thread is gone, the next wake opens a new thread in the channel.

## Switch

Settings → Features → Goals → `features.goals` (default on). Off: channel threads lose the
goal tools and the `<goals>` block, nothing wakes the agent for a goal, and the panel is hidden.
Saved goals stay.

## UI

- Right sidebar closed: a split view beside the conversation. The user drags its edge to
  resize it (`layout.goalsWidth`); it has no close button.
- Right sidebar open: a floating card at the top right. Its collapse button folds it into a
  top-bar button showing the goal count and the number waiting on the user.

## Paired devices

The remote methods `goals` (a channel's goals; empty while the switch is off) and `goalAct`
(the same actions as the panel) carry goals to paired devices, and a `goals` event with the
channel id tells them to read again (`shared/remote.ts`, `core/remote/host-api.ts`).

- iPhone: a channel with open goals shows a Goals bar under its channel row
  (`apps/owlto-ios/Owlto/UI/GoalsView.swift`), with the open-goal count and the asks that
  wait on the user. It opens a sheet with the goal list: Start on a draft, Done on the
  user's own tasks, the agent's proposals, and Pause, Resume, Complete, and Delete.

## Not yet

Per-goal budget, goals on another Mac's channels in the Mac window, PR/CI signals.
