# Changelog

Owlto's public release history starts with the current codebase. Earlier
development history is intentionally not carried forward.

## Unreleased

### Highlights

### Changes

### Fixes

## 2027.1.100

### Highlights

- The new Overview brings requests, active tasks, and searchable work history into one page.

### Changes

- Overview replaces the canvas map with a timeline of finished work along the bottom. Search or filter that history by month, project, or device. Handle requests at the top, follow active tasks by project and Mac, and right-click a task for worker and project actions. Choose Send to and write new tasks in the destination conversation. (#448)

- Owlto uses less memory at startup by loading past worker conversations when you open them. (#448)

- Worker history shows completion times and fills them in for older tasks when inbox history is available. (#448)

### Fixes

- If a paired Mac goes offline as you open a worker, the panel shows the last known task and retries the conversation when the Mac reconnects. (#448)

## 2026.12.3100

### Highlights

- Stable release with everything since 2026.12.2800: Skills & MCP for every coding agent, Owlto Workflow (off by default), channel goals the agent drafts and follows up, browser-style right sidebar tabs, a Send to menu on the Overview map, artifact hover previews, and automatic cleanup of finished workers' worktrees.

### Changes

- Workers: finished workers' worktree folders are cleaned up after 7 days by default (3, 7, 15 days or custom in Settings → Agents → Workspace) or when their thread is archived; branches stay, so the worker can go on. (#444)

- iPhone: a channel's goals show in a Goals bar under the channel row; its sheet starts drafts, finishes your tasks, answers the agent's proposals, and pauses, resumes, completes, or deletes goals. (#446)

### Fixes

- Usage: opening or refreshing the panel shows Antigravity quota in aligned columns, and hovering never starts the CLI. (#443)

## 2026.12.3000-beta.2

### Highlights

- Overview: send from the map's message box to General, a channel, or a new thread in a project, and right-click a stuck worker to mark it resolved.

### Changes

- Overview: the message box sends to General, a channel, or a new thread in a project (Send to menu), and right-clicking a blocked, undecided or failed worker marks it resolved. A Trackpad / Mouse switch in the top bar picks how the wheel moves the map. (#441)

- Worker artifacts: preview artifacts show in a card on hover and open large on click, replacing the Open preview button. (#442)

### Fixes

- Right sidebar: with many tabs open, the last tab no longer slides under the + button where it couldn't be closed. (#439)

- Model tiers: a dragged row now stays where it is dropped instead of jumping back first. (#438)

## 2026.12.3000-beta.1

### Highlights

- Channel goals: the channel agent drafts goals with tasks from the channel instructions, you review and start them, and it follows up on its own.

### Changes

- Channels: the channel agent drafts goals with tasks, you review and start them, and it follows up on its own; goals show beside the channel or as a card that folds into the top bar. (#435)

- iOS: pairing screen makes scanning the Mac's QR code the single primary action, with a full-bleed hero banner, clearer error recovery, and manual code entry tucked into a fallback sheet. (#434)

### Fixes

- Previews: HTML pages a worker saves in its artifacts folder render in the file viewer even when not reported as a preview. (#433)

## 2026.12.2900-beta.4

### Highlights

- Right sidebar: lists, workers, notes, files and browser pages open as tabs, like a browser, and stay open after restart.

### Changes

- Right sidebar: every list, worker, note, file, and browser page opens as its own tab like a browser, an empty sidebar offers every kind of tab, and open tabs come back after restart. (#431)

### Fixes

- Owlto Workflow: list rows and the detail header (back arrow, title) line up on one left edge, and a long description in a workflow's detail shows two lines until clicked. (#430)

## 2026.12.2900-beta.3

### Highlights

- Owlto Workflow: the Reusable flows tab becomes Owlto Workflow, with flow charts of each workflow's steps, forms to run them, and scripts that can ask your coding agents. Turn it on in Settings → Features.

### Changes

- Quotes: a message can quote any number of passages; extra quote tags fold behind +N. (#426)

- Owlto Workflow: scripts declare their params (static params) and event payloads (waitForEvent schema) with zod; Owlto checks runs and events against them and the tab shows a form to run a workflow or answer a waiting step, in place of JSON input. (#425)

- Owlto Workflow: the tab (renamed from Reusable flows) shows each workflow's steps as a flow chart read from its source, opens the code at a step, and runs a workflow by hand. (#425)

- Owlto Workflow: a switch in Settings → Features turns workflows on or off (off by default). When on, every worker gets the workflow tools whatever its permission, and connected coding agents get a bundled owlto-workflows skill. (#425)

- Workflows: scripts can ask Claude Code, Codex, Grok Build or Antigravity with claude(), codex(), grok() and antigravity(), passing a prompt and an optional output schema, and use the answer in their next steps. (#425)

- Projects: clicking a worker opens it in the right sidebar without moving the main area, on this Mac or another device; workers started in a channel open that channel instead of General. (#429)

### Fixes

- Worker panel: sending a message no longer unfolds earlier messages or moves the report. (#428)

## 2026.12.2900-beta.2

### Highlights

- New icons for mini apps and the Reusable flows tab, and a tidier Skills & MCP page.

### Changes

- Mini apps: mini apps now have their own icon in the sidebar tab, app list, cards, and worker references. (#423)

- Workflows: the Reusable flows tab has its own flow icon. (#421)

### Fixes

- Settings: Skills & MCP Add buttons sit in the tab row instead of over its divider, and the empty table no longer shows agent columns; MCP uses the official MCP logo. (#422)

## 2026.12.2900-beta.1

### Highlights

- Add your own skills and MCP servers once in Settings → Agents → Skills & MCP and pick which coding agents' workers get them.
- Agents can save durable workflow scripts and run them again, shown in a new Reusable flows tab.

### Changes

- Settings: new Agents → Skills & MCP page adds your own skills (from a folder) and MCP servers (new or pasted JSON) and picks which connected coding agents' workers get each, or all of them. (#419)

- Workflows: agents save durable JS/TS workflow scripts in Cloudflare Workflows syntax and run them again; state lives in its own workflows.db. Saved workflows and their recent runs show in a new Reusable flows tab in the right sidebar. (#417)

### Fixes

- Router on Grok Build and Antigravity: when a thread has to start a new agent session, because the Router instructions changed or the agent lost the old one, the new session now gets the worker state, projects, channel instructions, and memory. (#418)

- Router on Codex: a thread no longer sends the worker state, projects, channel instructions, and memory again with every message, and a thread that moves from Claude Code to Codex now takes them along. (#418)

## 2026.12.2800

### Highlights

- Stable release with everything since 2026.12.2200: note-to-note links and a new tag filter, the Hand-drawn style with hand-drawn owls in every style, one sidebar for General, Channels and your own threads, Mermaid in more places, `owlto update` on the Linux server, and your own OpenArtifacts server for every agent.

### Changes

- Agents and devices: the hand-drawn owls show in every style. Device assistants are gone: each device shows the Router owl on a background color you pick, and its device name is set in Settings → General → This device. (#412)

- Linux server: `owlto update` installs the newest release on your channel in place, checks its SHA-256, keeps the previous folder, and restarts the running server in the same process. (#411)

- Threads: a new thread's bar picks which Mac runs it again, so you can start a thread on another paired Mac. (#413)

- OpenArtifacts: connect your own OpenArtifacts server in Settings → Developer tools, and every agent can publish pages, read them, and reply to comments. (#414)

### Fixes

- Antigravity: connecting now loads the tab-separated model list from agy models, applies selected model variants over ACP, and uses xhigh instead of extra for thinking level. (#415)

## 2026.12.2700-beta.1

### Highlights

- Single-thread and regular thread modes are now one: General and Channels on top, your own threads in a Threads section below.
- Devices can use a relay you deploy on your own Cloudflare account.

### Changes

- Devices: use a relay you deploy on your own Cloudflare account (Settings → Devices → Connection details → Relay server, or `owlto relay server` on Linux); the iPhone app shows that relay's name next to each Mac reached through it. (#392)
- Threads: single-thread and regular thread modes are now one. The sidebar always opens on General and Channels, with your own threads in a new Threads section under them; Settings → Features → Hide Threads brings back the single-thread look. The user guide no longer asks you to pick a mode. Macs that used single-thread mode start with Threads hidden. (#408)

### Fixes

- Devices: a Mac no longer loses its internet connection to your other Macs when its relay sign-in is briefly missing, and one that already shows them as offline for good pairs with them again on its own once every Mac is updated. (#406)

## 2026.12.2600-beta.1

### Highlights

- A Mac that shows another Mac as offline can now reconnect to it by hand, and reconnects on its own as soon as that Mac is reachable again.

### Changes

### Fixes

- Devices: a Mac that shows another Mac as offline can reconnect to it by hand (device details or the device switcher), and reconnects on its own as soon as that Mac reaches it or the relay lists it online, instead of waiting out a backoff of up to five minutes. (#404)

## 2026.12.2500-beta.1

### Highlights

- A new Hand-drawn style gives Owlto illustrated owls on warm paper and midnight blue, on Mac and iPhone, with three matching app logos. Owl Circle is the new default logo.

### Changes

- App logo: Three hand-drawn owl logos join the picker, with Owl Circle as the new default on macOS and iOS; the three Trio logos are gone, and anyone using one moves to Owl Circle. (#401)
- Appearance: The Hand-drawn style replaces Doodle with illustrated owl avatars, warm paper and midnight blue themes, and typing animations that respect reduced motion. (#400)
- iOS: The Hand-drawn style matches the desktop's illustrated owls and paper colors, and the Night Shift style is removed; phones using it switch to Standard. (#401)

### Fixes

## 2026.12.2300-beta.1

### Highlights

- Notes link to each other: type [[ in the note editor to link another note, click a link to open it in the sidebar, and agents can write and follow these links. The Notes tag filter is now one row with a +N panel for every tag, where you can rename, merge, or remove tags.

### Changes

- Notes: link one note to another with [[ in the note editor; links open the note in the sidebar from notes and messages on Mac and iOS, and agents can write and follow them. (#395)
- Notes: the tag filter is one row with a +N panel for every tag; right-click a tag to rename, merge, or remove it; the tag line suggests existing tags, and agents reuse existing tags when saving notes. (#398)
- Mermaid: diagrams now draw in the note editor, your own messages, worker notes, and the iPhone app. (#394)
- Sidebar: in single-thread mode the main conversation is # General, the device switcher is gone, and other Macs' conversations show first under their device in Channels. (#396)

### Fixes

- Grok Build: the model list is no longer empty with Grok Build 2.x, whose CLI prints model IDs without names. (#390)
- Threads: messages are evenly spaced; no more touching messages in channels or a large gap after long replies. (#393)
- File viewer: file links in worker reports open the right file, inline code that names no openable file stays plain text, and links into a removed worker's worktree open the project's copy. (#397)

## 2026.12.2200

### Highlights

- Stable release with everything since 2026.12.1800: TeX math in Markdown, a sidebar reminder when a coding agent CLI has an update, Cursor shown as Grok Build (and working in untrusted folders), one card grid on the Projects page, and single-thread threads that move to another agent when theirs fails.

### Changes

### Fixes

## 2026.12.2100-beta.3

### Highlights

- Grok Build threads and workers work again in folders the CLI had not trusted, and in single-thread mode a thread whose coding agent fails moves to another connected agent.

### Changes

### Fixes

- Grok Build: threads and workers no longer fail with "Grok Build stopped before the turn finished" in a folder the CLI had not trusted; Owlto now starts it with --trust. In single-thread mode, a thread whose coding agent fails moves to another connected agent and sends the message again. (#387)

## 2026.12.2100-beta.2

### Highlights

- Channels from every paired Mac now show in the sidebar grouped by device, Cursor is now shown as Grok Build, and the Projects page puts every project card in one grid.

### Changes

- Channels: with paired Macs, every Mac's channels show in the sidebar grouped by device, fold per device, and open on their own Mac; iOS lists them per Mac in the devices sheet. (#386)

- Projects: the Projects page lays every project card in one grid; with paired devices each card shows its device at the foot instead of per-device headings. (#385)

### Fixes

- Agents: Cursor is now shown as Grok Build (formerly Cursor), its update reminder follows Grok Build releases, and a CLI installed as grok is found. (#383)

- Device switcher: the menu no longer jumps when you open it. (#380)

- Menus: long menus such as the thread model picker now scroll instead of running off the screen. (#382)

## 2026.12.2100-beta.1

### Highlights

- TeX math renders in Markdown on Mac and iPhone, and the left sidebar tells you when a coding agent CLI has an update you can install in one click.

### Changes

- Agents: the left sidebar shows when a connected coding agent CLI has a newer release, with an Update button that runs the CLI's own update command. (#378)

- Markdown: TeX math ($…$ and $$…$$) renders with KaTeX in threads, worker notes, notes, the note editor, and the file viewer, and with SwiftMath on iPhone. Prices such as $5 stay text. (#376)

### Fixes

- Router: a conversation opened on another device now starts at its latest message, and the scroll-to-bottom button reaches the real end while rows are still loading. (#377)

## 2026.12.1800

### Highlights

- Stable release with everything since 2026.12.1300: single-thread mode (Beta, in Settings → Features) with # channels and Scheduled tasks in the right sidebar, a named owl assistant for each Mac, list_notes and read_note tools, and shorter worker reports.

### Changes

### Fixes

- Single-thread mode: the message router keeps follow-ups in the current thread instead of asking which thread they belong to. (#372)

## 2026.12.1800-beta.1

### Highlights

- Automation becomes Scheduled in the right sidebar, channels get easier to set up and can take work from the main thread, and a device switcher shows another Mac's Router in this window again.

### Changes

- Scheduled: Automation is now Scheduled and lives in the right sidebar; in single-thread mode each channel and the main conversation list their own scheduled tasks, and Projects is back as the first right sidebar tab. (#366)

- Channels: a new channel is named in place in the sidebar; Enter or leaving the field creates it, an empty name cancels. (#365)

- Channels: a new channel is set up by its message router, which saves the instructions from the user's answer instead of starting a work thread; archiving a channel archives its threads too. (#365)

- Channels: main-thread Routers see the user's channels and can read one with read_channel and hand work to one with send_to_channel, which the channel's message router places in its threads. (#365)

- Devices: a device switcher at the top of the left sidebar shows another paired Mac's Router in this window again, like the iPhone app's device chip. (#368)

- iPhone: channels of a single-thread Mac show in a row under the device chip; switch, send, create, rename, edit instructions, archive, and delete them from the phone. (#367)

### Fixes

- iOS: thread and conversation lists keep scrolling to show new messages and growing replies while you are at the end. (#369)

## 2026.12.1700-beta.1

### Highlights

- Single-thread mode gets # channels, each with its own instructions, and workers send short, precise reports with long write-ups in a Markdown file.

### Changes

- Channels: single-thread mode gets # channels in the sidebar, each with its own instructions that its Router asks you about when created; edit them by hand or ask Owlto to change them. (#363)

- Workers: reports to the Router are asked to stay short and precise; long write-ups go into a Markdown file the user can open. (#362)

## 2026.12.1600-beta.2

### Highlights

- Each Mac now only sends messages into its own Router; other Macs' projects and workers stay visible but view-only, and hand-offs deliver without switching the window.

### Changes

- Devices: this Mac's window no longer opens or sends messages into another Mac's Router; the left sidebar lists only this Mac's threads and projects, other Macs' projects and workers on the map and in Projects are view-only, and Router hand-offs deliver without switching the window. (#360)

## 2026.12.1600-beta.1

### Highlights

- Each Mac or Linux server now has its own named owl assistant, the Router and workers can look up notes with list_notes and read_note, and the Linux server CLI gets single-thread mode.

### Changes

- Linux server: single-thread mode from the terminal: `owlto mode`, `owlto say` (shows the thread the message router picked, or its question) and `owlto conversation`. (#353)

- Notes: the Router and workers can find notes with list_notes (by tag or words) and read a whole note and its files with read_note, so they no longer need to open the notes folder, which macOS can block in iCloud Drive. (#357)

- Devices: each Mac or Linux server now has its own assistant with a name and owl avatar, shown in conversations, the sidebar, the map, and hand-off cards; set it in Settings → General. (#356)

- Single thread: a scroll-to-bottom button appears after you scroll up the conversation. (#358)

### Fixes

- iOS: in single-thread mode the message field empties after sending again. (#354)

- Projects list: the gear and fold buttons now line up vertically with the project's status dot. (#355)

## 2026.12.1500-beta.2

### Highlights

- New users pick single-thread or regular threads in the setup guide, worker panel messages stay out of the Router thread, and the iOS app gets a lower, blurred bottom bar.

### Changes

- iOS: the bottom tabs sit closer to the screen edge with no shared pill, the current tab on a light gray background; the page blurs and fades under them with the system scroll edge effect (frosted glass before iOS 26); the new thread button floats at the bottom right above them; and while the keyboard is up the tabs stay behind it and only the message field rises. Tapping a conversation puts the keyboard away. On a Mac that runs one conversation, the list opens at the latest message without blank space, loads 5 threads at a time and shows them together, has a jump to latest button, and the phone remembers the mode so the tab opens in the right layout. (#349, #350)

- User guide: new Thread mode step lets new users pick single-thread or regular threads. (#348)

- Workers: messages written in a worker's panel or on the map no longer repeat in the Router thread; the Router and Dreaming still read them. (#351)

## 2026.12.1500-beta.1

### Highlights

- Single-thread mode (Beta, in Settings → Features): each device keeps one conversation and a message router agent files every message into the right thread. The Router also knows which projects and mini apps live on your other Macs, and the iOS app shows one Mac at a time.

### Changes

- Router: single-thread mode (Settings → Features, Beta). Each device has one conversation; a message router agent places every message in the right thread or asks first, threads show as one list split by wavy lines, and the left sidebar lists Devices and Projects. Each device shares its mode with your other devices, and its conversation shows the way it runs it: a device in single-thread mode is one conversation, a device that keeps threads lists them with a + to start one there. (#346)

- Router: knows which projects and mini apps live on your other Macs and no longer sends a worker for a project that is on another one; with Router collaboration on, it shows a Send to <Mac> button that moves the message there. (#340)

- iOS: the app shows one Mac at a time, picked from a device button at the top of Threads and Needs You, so every message names the Mac it goes to; the device list marks a Mac with something waiting, and a Mac that keeps threads has a + and its latest threads there. A Mac in single-thread mode shows as one conversation, the way it runs on the Mac, with the router's questions as buttons and the message field above a smaller dock. (#346)

- Workers: prompted to stop the temporary services they started before reporting back, close the browser pages they finished with, and explain which services are still running. (#341)

- Server: each release now carries Linux tarballs (x64, arm64) of the Owlto server, built and smoke-tested by a new Release server workflow. (#342, #343)

### Fixes

- Browser: the panel stays open when its last tab closes, and New tab takes focus. Owlto closes idle worker tabs after 30 minutes and keeps tabs you’re holding open. Worker browser calls recover after a dropped connection and can use pages again after idle cleanup. (#341)

## 2026.12.1300

### Highlights

- Stable release with everything since 2026.12.1200: a four-step setup guide you can pick up again from the title bar, the worker panel shows the model, effort and branch above its message box, and worker statuses stay current.

### Changes

- Setup: a four-step guide helps you connect coding agents, add projects, and rank worker models. On first setup, Owlto picks a connected Router agent for new threads; you can change it before sending your first message. If you skip setup, resume it from User guide in the title bar or hide the shortcut for good. (#337)

- Workers: the worker panel shows the model, reasoning effort and branch the worker runs on in a line above its message box; the "not pushed" note is gone and the message box has no focus outline. (#335)

- iOS: the Notes tab is now opt-in, turned on in Settings → Features → Notes (off by default, like on the Mac), and the bottom dock shows icons only. (#334)

### Fixes

- Workers: resolved workers now show as resolved everywhere, a late agent event no longer leaves a finished worker stuck on running, and statuses from other Macs catch up after a snapshot load or a reconnect. (#333)

- Messages: raw HTML or SVG typed in a message now shows as the text you typed instead of vanishing into blank lines. (#336)

- Worker artifacts: web links show one small site icon in place of the globe, on the same line as the link. (#338)

## 2026.12.1200

### Highlights

- Stable release with everything since 2026.12.1100: new threads get a short summarized title, Enter now sends messages by default (choose Enter or Command-Enter in Settings → General), and mini apps can be shared and updated as signed .owltoapp files.

### Changes

- Mini apps (experiment): share an app as a signed .owltoapp file from its settings, and import one from the Mini apps tab. Only the source is shared; Owlto checks the signature, builds the app on your Mac, and the app starts with nothing allowed. (#328)

- Mini apps (experiment): a newer shared file of an app you imported, signed by the same author, now updates it in place. The update shows what it newly asks for, which starts not allowed, and keeps the app's data and settings; older files are refused. (#330)

- Messages: web links show the site's own icon when it has one, fetched once per site and cached; links without one keep the globe. (#331)

- Settings: choose Enter or Command-Enter to send messages in General; Enter is the default, so the thread message box now sends with Enter. (#326)

### Fixes

- Mini apps (experiment): reading the selected text now works in Chrome and Electron apps such as Lark, Notion, and Cursor. When an app does not report its selection to Accessibility, Owlto presses ⌘C in it as the hotkey opens the panel and then puts your clipboard back as it was. (#327)

- Messages: the globe icon before a link now lines up with the link text. (#329)

## 2026.12.1200-beta.1

### Highlights

- New threads get a short title summarized from the first message.

### Changes

- Threads: a new thread gets a short title summarized from its first message, once; pick the agent and model in Settings → Agents. (#323)

- Settings: Features → Mini apps shows the mini app skill; click it to read it in place; the file viewer now shows Markdown frontmatter as YAML. (#324)

### Fixes

## 2026.12.1100

### Highlights

- Stable release with everything since 2026.12.300: one Agents page with model tiers the Router picks from, a Router agent and model per thread (Cursor and Antigravity can run the Router too), and Mini apps.
- Settings has a Features page; Notes and the Memory page are off until turned on there.
- Remote Router, Devices, the iPhone app, and collaboration between Macs stay with Macs on the beta update channel.

### Changes

### Fixes

## 2026.12.1100-beta.3

### Highlights

- Mini apps: cleaner app settings with permission switches that save as you go, and the Apps folder now lives in Settings → Features → Mini apps.

### Changes

- Mini apps: app settings are cleaner, with permissions as switches and changes saved as you make them. (#320)

- Mini apps: the Apps folder is set in Settings → Features → Mini apps; the Apps project no longer has its own settings pages. (#317)

- Settings: folder and file paths show as one compact line with ~ for home, Show in Finder on click, and Change / Use default inside it. (#319)

## 2026.12.1100-beta.2

### Highlights

- Settings: a Features page with grouped switches for Memory, Notes and Mini apps, and Agents now holds Workspace and Usage stats as sub-pages.

### Changes

- Settings: Experiments is now Features, grouped into Memory, Notes and Mini apps with Beta badges on switches that may still change. The Memory page and Notes are off until turned on there (Notes off also removes the agents' note tools); Mini apps are on by default. GitHub moved into Developer Tools as its first tab. (#314)

- Settings: Workspace settings and Usage stats moved under Agents, which folds open in the sidebar. (#315)

### Fixes

- Settings: the reasoning effort select in the model tiers is wider and no longer runs over the remove button. (#313)

## 2026.12.1100-beta.1

### Highlights

- Settings: one Agents page with model tiers, an ordered list of agent, model, and effort that the Router picks from by how hard the task is.

### Changes

- Mini apps (experiment): install an owlto-mini-app skill into Claude Code, Codex, Cursor, and Antigravity from the Mini apps tab, so agents outside Owlto can build mini apps; apps can now import small images and fonts. (#306)

- GitHub: removed the Pull requests page and its sidebar and menu entries; worker pull request status and auto follow-up stay, and the auto follow-up switch moved to Settings → GitHub. (#309)

- Mini apps (experiment): delete an app from its settings, after confirming; this removes its folder (code and build) and all data Owlto keeps for it (storage, permissions, settings, hotkey, AI call log). (#308)

- Settings: one Agents page lists every coding agent with its account and access, then the model tiers: an ordered list of agent, model, and effort that the Router picks from by how hard the task is, harder tasks higher up. Projects can keep their own tiers. The Router & Workers page and the Workers' highest-permission cap are gone. (#310)

### Fixes

- Settings: the Back button and the sidebar toggle sit further from the macOS window controls, so their hover background no longer touches the green light; the left sidebar's thread list scrolls without showing a scrollbar. (#307)

## 2026.12.900-beta.1

### Highlights

- Mini apps (experiment): ask the Router for a small app, a worker builds it, and it opens in its own window or as a floating panel with a global hotkey.

### Changes

- Mini apps (experiment): turn on Settings → Experiments → Mini apps, then ask the Router for a small app such as an English grammar helper; a worker builds it in the new Apps project and it opens in its own window from the Mini apps tab or the worker's report, where it can use AI on your agent after you allow it. Each app's settings choose its agent and model, cap its AI requests per minute and per day, show its recent requests, and turn on the websites its manifest asks to reach; apps can stream AI answers and send images. An app can also open as a floating panel over every app that hides when you click elsewhere or press Esc, and any app can get a global hotkey in its settings. (#301)

- Mini apps (experiment): apps can read the text selected in the app you were in, write text back into it, see its name, and capture the screen, each after you allow it; Owlto needs macOS Accessibility or Screen Recording access for these and offers to open System Settings. App settings show and take back these permissions. (#302)

- Mini apps (experiment): apps follow Owlto's own theme and language instead of only macOS's, and update as soon as you change them; the app window's permission prompts are in Owlto's language too. (#303)

- Mini apps (experiment): a line such as ::app{id="english-grammar"} in a note or a Router reply shows the app as a card with an Open button that opens its window; the Router uses it for apps workers report. On iPhone the card names the app and says it opens on the Mac. (#304)

### Fixes

## 2026.12.700-beta.1

### Highlights

- Settings → Devices is one My devices list: Macs on the same relay account pair both ways on their own, and the Projects page and sidebar group projects by device.
- Each Router thread picks its own agent and model, and Cursor and Antigravity can now run the Router.

### Changes

- Devices: Settings → Devices is one My devices list with a This Mac card and per-device details. Macs on the same relay account pair both ways on their own, a Mac on the same network pairs both ways with one code, each device has its own Can use this Mac switch, and Router collaboration links paired Macs automatically (Off / Projects only / Ask me first / Trusted). The relay no longer pairs Macs across accounts. (#294)

- Router: each thread picks its Router agent and model in a floating bar pinned under the thread, fixed once the thread starts; the device picker for new threads moved into the same bar; Settings no longer has a global Router engine. (#296)

- Router: Cursor and Antigravity can now run the Router as well as workers. (#292)

- Projects sidebar: with paired devices, the right sidebar's Projects list groups projects by device and follows the device filter, as the map does; workers open on their own device, settings and the Workspace offer show for this Mac only, and adding a project switches back to this Mac. (#297)

- Projects page: with paired devices, the Projects page groups its cards by device and follows the device filter; a card opens its project on its own device, and opening the page no longer switches back to this Mac. (#299)

- iOS: with several Macs paired, Threads is one list with a device filter and device icons, asks between devices show as a card with a five-step track and on a Between devices page (lanes split at the hinge on an open iPhone Duo), asks from another device can be allowed or declined from Needs You, and a new thread picks its device from a chip in the composer. (#295)

### Fixes

- Devices: messages and asks between Macs travel between paired threads, so a follow-up ask keeps the other Mac's thread and a later message lands in the thread that asked instead of a new one; an ask handed to a worker that already exists stays open until that worker reports instead of ending at once. (#298)

## 2026.12.600-beta.3

### Highlights

- Paired devices share one thread list with a device filter, each device gets its own icon, and the overview map groups projects by device with asks between Macs drawn as arcs.

### Changes

- Devices: each device gets an icon you can change in Settings → Devices, and with paired devices the thread list shows every device's threads in one list with a device filter, and the overview map groups projects under a hub and a tinted area per device. (#289)

- Devices: with paired Macs, asks between them show as arcs on the overview map, threads on any device can be pinned, renamed, and archived from the list, the device filter is remembered, and a new thread can start on a chosen device. (#290)

### Fixes

## 2026.12.600-beta.2

### Highlights

- Settings → Devices is laid out as one module per feature, and the Mac collaboration switch moves there from Experiments.

### Changes

- Devices: Settings → Devices lays each feature out as its own module, Others use this Mac, Use other Macs, and Mac collaboration, each with its devices and actions, and the Mac collaboration switch moves there from Experiments. (#287)

- iOS: a working Router shows the typing owl with a bubble of bouncing dots and a Stop pill, as on the Mac, instead of the "Router is working" text. (#286)

### Fixes

- iOS: wide Markdown tables scroll sideways and stay put, and cells show their full text. (#285)

## 2026.12.600-beta.1

### Highlights

- Redesigned Settings → Devices: each phone or Mac shows once, and one Add device dialog pairs an iPhone or another Mac.

### Changes

- Devices: Settings → Devices shows each phone or Mac once, with everything it does with this Mac, under cards for each feature; one Add device dialog pairs an iPhone in three steps or another Mac either way, and the iPhone app's pairing steps match it. (#283)

### Fixes

## 2026.12.500-beta.1

### Highlights

- Beta-channel Macs keep Remote Router, Devices, and cross-device collaboration on stable builds.

### Changes

- iOS: notes show `::html` pages in a sandboxed web view instead of a stand-in card. (#280)

### Fixes

- Remote Router: Macs on the beta update channel keep Devices, the relay, and cross-device collaboration after updating to a stable release. (#281)

## 2026.12.300

### Highlights

- Stable release with everything since 2026.11.3000: App Store Connect releasing, HTML pages inside notes, inline @ mention chips, and reorganized Settings.
- Overview groups finished workers by day.
- Remote Router and the iPhone app stay in beta builds.

### Changes

- Overview: finished workers open into date groups (Today, Yesterday, earlier dates), newest day open. (#278)

### Fixes

## 2026.12.300-beta.1

### Highlights

- Settings are reorganized: one General page and one Developer Tools page.

### Changes

- Settings: a new General page at the top holds Profile, Appearance and Updates as sections of one page; Browser, iOS Simulator and App Store Connect share one Developer Tools page with a tab each; buttons are flat with no shadow; redrawn App Store Connect icon. (#276)
- Router: onboarding and the built-in Router engine are hidden for now; new installs start the Router on Claude Code. (#276)

## 2026.12.200-beta.2

### Highlights

- Notes: show your own HTML pages inside a note.

### Changes

- Notes: an ::html{src="page.html"} line shows an HTML page kept in the note's own files folder, sandboxed, with web access over https but never to this machine or the local network; agents write those files with save_note and edit_note, and they move to the Trash and into iCloud with the note. (#274)

## 2026.12.200-beta.1

### Highlights

- App Store Connect: release your iOS app from Owlto.

### Changes

- App Store Connect: add an App Store Connect key in Settings, link a project to its app, and open a new App Store tab in the right sidebar to see builds, TestFlight groups, and App Store versions. Send builds to TestFlight groups with What to Test, invite testers, create versions and edit their build, release options, text, and screenshots, submit them for review, and release them, with a confirmation before each step that can't be undone. Owlto can notify you when a build finishes processing or a review status changes. (#271, #272)

## 2026.12.100-beta.2

### Highlights

- Fixes for Router quotes, sent @ mention chips, and agent permissions.

### Fixes

- Router: Backspace in an empty message box no longer removes a quoted passage; remove a quote with its X. (#267)
- Router: sent messages show every @ mention as a chip where it was typed, with its own icon (agent and worker owls, note icon, project icon); the draft shows the same chips. (#268)
- Workers: an agent's own permission, such as Cursor set to Full access, is no longer lowered to Highest worker permission; the cap now limits only what the Router asks for. (#269)

## 2026.12.100-beta.1

### Highlights

- @ mentions stay inline in the Router editor, and one message can name several workers, agents, and notes.
- Click a table cell in a note to edit just that cell.

### Changes

- Router: @ mentions of workers, agents, and notes stay inline where they were typed as chips, and one message can name several of each. (#265)

### Fixes

- Notes: click a table cell to edit just that cell, instead of the table turning back into Markdown. (#264)

## 2026.11.3000

### Highlights

- Stable release with everything since 2026.11.1800: Antigravity workers, the in-app Owlto Browser, worker conversations and notes in the right sidebar, worker HTML previews, and the iOS Simulator panel.
- Notes and the message box edit as live Markdown.
- Remote Router and the iPhone app stay in beta builds.

### Changes

- Notes: edit notes in place as live Markdown, with no double-click and the file saved exactly as typed. (#261)
- Router: the message box shows Markdown as you type, and sent messages render as Markdown. (#262)

### Fixes

## 2026.11.3000-beta.2

### Highlights

- Type @ in the Router editor to pick which coding agent the message's workers use.
- Unsent drafts stay put when you switch pages or threads.

### Changes

- Router: type @ in the Router editor to pick a connected coding agent (Claude Code, Codex, Cursor, Antigravity); the Router must start that message's workers on it. (#259)

### Fixes

- Router: a thread's unsent draft, with its files and notes, now stays when you switch pages or threads; each thread and the new thread keep their own, and sending clears it. (#258)

- Router: typing @ at the start of a new line opens the mention menu again. (#259)

## 2026.11.3000-beta.1

### Highlights

- Notes open in the right sidebar, so you can read and edit them without leaving the thread you are in.
- The Notes list has tag chips, sections by date, and a switch between cards and a plain list.

### Changes

- iOS app: laid out for iPhone Duo. The dock stands in the side bar, Threads splits at the hinge, Needs You shows two cards side by side, and a half-open, turned thread keeps the conversation above the hinge with the composer and its decisions below. (#255)

- Notes: notes open in the right sidebar without leaving the current view, and the Notes list is redesigned with tag chips, sections by date, and a switch between cards and a plain list. (#256)

## 2026.11.2900-beta.1

### Highlights

- Routers on linked Macs can work together: message each other, see each other's projects, and ask each other for help (experiment).
- Workers can show HTML pages and images as previews you open right in the app.
- Delete notes from the list, a selection, or the editor.

### Changes

- Remote Router: cross-device collaboration (experiment). Routers on linked Macs can message each other, read each other's project list, and ask each other for help; answers come back on their own when the work is done, and asks can be cancelled. Macs on the same relay account can link without pairing by hand, and the iPhone shows these messages and can allow asks. (#251)

- Relay: `POST /v1/account/introduce` lets one of an account's Macs leave another a short note, used to link Macs for cross-device collaboration. (#251)

- Devices: the relay connection shows a status card with why it is not connected, when it last was, when it retries, and a Reconnect button. (#252)

- Workers: report HTML pages and images as previews, saved in a task artifacts folder outside your projects; open them rendered in the app, isolated from the app and the network, and switch between the preview and its source. (#248)

- Notes: delete notes from a tile's right-click menu, from a selection of notes, or from the editor, each behind a confirmation dialog. Deleted notes go to the Trash, where Finder can put them back. A note renamed, replaced, still only in iCloud, or already gone stops the delete, and the dialog says which notes went and which did not. (#247)

- Workspace: choose which coding agents and models Workspace tasks use, in Settings → Workspace → Coding agents. (#246)

- iOS app: a new look and layout. Night Shift is the default style, a dock replaces the tab bar, Threads shows the workers that are out, Needs You opens on a card you can answer, and Devices moves into Settings. (#250)

- iOS app: the thread page works like the desktop thread: attach files to Router messages, see a message's files and forwards, long-press to copy or quote, jump back to the latest message, open the Router's steps, see its errors, and rename the thread. (#249)

### Fixes

- iPhone app: when the relay refuses the phone's ticket, it now says to remove the Mac and pair again instead of showing the Mac as unreachable or offline. (#253)

## 2026.11.2800-beta.1

### Highlights

- Pin and rename threads from a right-click menu in the sidebar.
- The phone stays connected to the Mac over the relay through sleep, App Nap, and network changes.

### Changes

- Notes: the Router and workers can edit an existing note with a new edit_note tool, changing its title, tags, or text, instead of only adding new notes. (#243)

- Threads: pin threads to a Pinned section and rename them from a right-click menu in the sidebar or by double-clicking the title; Archive moved into the same menu. (#242)

### Fixes

- Remote Router: the phone reconnects to the Mac over the relay more reliably after the Mac sleeps, naps in the background, or changes networks; turning the relay on also keeps the Mac awake on power. (#241)

## 2026.11.2600-beta.1

### Highlights

- iPhone can read and edit the notes a Mac syncs through iCloud, and iCloud Drive now shows the Owlto folder.

### Changes

- iOS app: a Notes tab shows the notes in Owlto's iCloud folder, the ones a Mac syncs once iCloud sync is on, and lets you edit them and write new ones. Files also shows the Owlto folder. (#237)

- iOS app: a Theme picker in Settings (System, Light, Dark), and New thread starts a thread in one tap. (#238)

### Fixes

- Mac app: Info.plist keys from the build config now reach the top level, so iCloud Drive can show the Owlto folder, a second copy of Owlto no longer opens, and macOS shows the local network prompt for Remote Router. (#237)

- Usage: Claude Code shows "Signed out" when the CLI has no login and "Could not read usage" when the usage read fails, instead of saying the account has no plan limits. (#234)

## 2026.11.2500-beta.2

### Highlights

- iCloud Notes sync in Experiments can now be turned on in the packaged app.

### Changes

### Fixes

- Notes: the packaged app now includes the iCloud helper, so the iCloud sync switch in Experiments can turn on, and an unavailable switch says the real reason. (#235)

## 2026.11.2500-beta.1

### Highlights

- Experimental: keep your notes in iCloud Drive so your Macs and iPhone share them.
- The right sidebar keeps one width for every tab.

### Changes

- Right sidebar: keeps one width for every tab and only changes when you drag it, remembered across restarts. (#229)
- Notes: an experimental switch in Settings → Experiments keeps notes in iCloud Drive, so your Macs and iPhone share them; turning it off copies them back. (#230, #232)
- iOS app: messages render Markdown: headings, lists and task lists, code blocks with a copy button, quotes, tables, and blue links. (#231)

### Fixes

- Notes: a note in a synced folder that is not downloaded yet stays in the list and on its boards, and conflict copies get the same id on every device. (#230)

## 2026.11.2300-beta.2

### Highlights

- Quote a selection from a thread message into your next message.
- The worker conversation in the right sidebar scrolls again.

### Changes

- Router: select text in a thread message and Quote it with a note; quotes wait as tags above the editor and go out with the next message. (#225)
- Projects sidebar: an opened project lists its 5 latest workers, finished ones included, with a row that loads 10 earlier at a time. (#226)

### Fixes

- Window drag: the worker conversation in the right sidebar scrolls again; only title bars drag the window, not whole sidebars. (#227)

## 2026.11.2300-beta.1

### Highlights

- A worker's conversation now opens in the right sidebar, next to the Router thread.
- The update notice links to the new version's release notes.

### Changes

- Workers: a worker's conversation opens in the right sidebar with its actions in a second bar; clicking a project there folds its workers. (#222)
- Updates: the update notice links to the new version's release notes, and Check for Updates in the app menu shows a small corner notice that follows the check, download, and ready steps instead of opening Settings. (#223)

### Fixes

- Settings: the Settings sidebar no longer scrolls away with a long page. (#222)

## 2026.11.2200-beta.4

### Highlights

- Antigravity CLI joins Codex, Claude Code, and Cursor as a worker agent.

### Changes

- Agents: Antigravity CLI (agy) can run workers next to Codex, Claude Code, and Cursor, with its own owl. (#220)

### Fixes

## 2026.11.2200-beta.3

### Highlights

- Fixes the blank window on launch in 2026.11.2200-beta.2.

### Changes

### Fixes

- Startup: the window no longer stays blank on launch; the preload could not load in its sandbox since the iOS Simulator panel landed. (#218)

## 2026.11.2200-beta.2

### Highlights

- Watch a booted iOS simulator live in a new Simulator panel, and let workers install, launch, and drive their app on it.

### Changes

- iOS Simulator: a Simulator panel in the right sidebar shows a booted iOS simulator live, and workers get simulator tools to install, launch, look at, and drive their app, with your OK per device and for installs below full access. Works with Xcode 27, and offers Repair input when Xcode disconnects the simulator's input. (#216)

### Fixes

## 2026.11.2200-beta.1

### Highlights

- Workers now browse in an Owlto Browser panel inside the app instead of a separate Chrome window, and can hand a tab to you for a sign-in or captcha.
- The default app icon is now the Huddle cream owl.

### Changes

- Browser: workers now browse in an Owlto Browser panel in the right sidebar instead of a separate Chrome window. Tabs show which worker drives them, sign-ins persist, and you can take over a tab and hand it back. Google Chrome is no longer needed. (#214)
- Browser: workers can hand a tab to you for a sign-in or captcha and wait, with a notification; Claude Code workers get Owlto's browser too (Claude in Chrome now defaults off); each worker's downloads go to its own folder and it gets the paths; Settings → Browser adds site rules (allow, ask, block), asking before forms are submitted on signed-in sites, clearing sign-ins, and the downloads folder. (#214)
- App icon: the default macOS and iOS app icon is now the Huddle cream owl. (#212)

### Fixes

- Router: while a connected agent is still starting at launch, the Router's owl shows a loading ring instead of flashing the setup notice. (#213)

## 2026.11.2000-beta.2

### Highlights

- Remote Router comes to beta: turn on Connect devices in Settings → Devices to drive this Mac's Router from another Mac or the iOS app, over the same network or the Owlto relay.
- Mark a failed or blocked worker resolved from the Projects panel.

### Changes

- Remote Router: beta builds can connect devices. Turn on Connect devices in Settings → Devices to pair the iOS app or another Mac over the same network or the Owlto relay, then drive this Mac's Router from there. (#210)
- iOS app: an iPhone app for Remote Router; pair it with a Mac to read threads, message the Router, steer or stop workers, and approve requests or answer questions from the Needs You inbox. (#197)
- iOS app: a Doodle style matching the Owlto website and the desktop's Doodle skin, in light and dark modes. Switch it in Devices > Style. (#198)
- iOS app: on iPad and an open iPhone Duo, threads show beside the list, and on iPhone Duo the bars follow the system's vertical layout. (#201)
- iOS app: ships a privacy manifest, and owlto.dev has Privacy policy and Support pages for the App Store listing. (#209)
- Projects panel: hover a failed or blocked worker and click the check mark to mark it resolved, so it stops waiting on you in the panel and the map; it comes back if it runs again and gets stuck. (#208)
- Router: while the Router works, its owl types and bubble dots bounce like a worker's, with a Stop button next to them. (#207)

### Fixes

## 2026.11.2000-beta.1

### Highlights

- Drop files on the Router page to attach them to your message; the Router's model receives them.
- Codex workers recover from usage-check timeouts and unexpected local Codex exits.

### Changes

- Router: drop files anywhere on the Router page to attach them to your message; images show as square thumbnails that open in an image viewer, other files as tiles with their type and first lines, and the Router's model receives them. (#205)

### Fixes

- Codex tasks keep running when usage checks time out. Owlto automatically reconnects after an unexpected local Codex exit. (#200)

## 2026.11.1800

### Highlights

- Owlto's first stable release: a Router you talk to that sends work to your local Claude Code, Codex, or Cursor as workers, each in its own worktree.
- Everything from the 2026.11 betas ships here: Memory, Notes, Automations, the Pull Requests page, the File viewer, web browsing for workers, and self-updates.
- Workers can find and read your notes without asking.

### Changes

- Notes: workers are told where the notes folder is and can read note files there without asking. (#193)

### Fixes

## 2026.11.1700-beta.3

### Highlights

- Every worker now runs at the permission level you set in Settings, and read-only Codex and Cursor workers can use the browser tool.
- Settings → Updates shows your device ID; installs now follow the stable update channel by default.

### Changes

- Workers: read-only Codex and Cursor workers get Owlto's browser tool, and every worker runs at the permission set in Settings instead of one the Router picks. (#188)
- Updates: the update channel is hidden and defaults to stable; five clicks on the device ID at the bottom of Settings → Updates reveal it. (#190)
- Workers: the worker panel message box placeholder now reads "Do anything." (#189)

### Fixes

## 2026.11.1700-beta.2

### Highlights

- Click a file path in an agent message to open it in a File viewer right inside Owlto.

### Changes

- File viewer: clicking a local file in an agent message opens it in a new File viewer tab in the right sidebar. Code gets syntax colors, Markdown is rendered, images and folders are shown, and Open in sends the file to your editor or Finder. (#186)

### Fixes

## 2026.11.1700-beta.1

### Highlights

- Workers can browse the web: Claude Code workers use Claude in Chrome, and Codex and Cursor workers get a Playwright browser tool.
- The Router and workers can save notes for you.
- A new Projects page in the left sidebar lists the Workspace and all your projects.

### Changes

- Workers: Claude Code workers can use Claude in Chrome, and Codex and Cursor workers get a browser tool that runs Playwright scripts in a Chrome window. Both have a Settings switch, on by default; read-only workers never get the browser tool. (#182)
- Notes: the Router and workers can save text to Notes with a save_note tool. (#180)
- Projects: the left sidebar gets a Projects page listing the Workspace (the default working folder) and every project as cards, with a settings button (shown on hover) to each one's settings and an Add project button. (#183)
- Overview: project nodes no longer show an Open conversation button; double-click or press Enter to open a project's conversation. (#179)
- Analytics: release builds send an app_active event the first time you use Owlto each day (launch, a focused window, or an action), so daily active users stay counted while the app stays open for days. Background automation workers do not count. (#181)

### Fixes

## 2026.11.1600-beta.5

### Highlights

- Owlto connects only the coding agents you choose, and shows which ones are not installed.
- The window opens maximized on first launch and remembers its size and position.

### Changes

- Agents: Owlto no longer connects coding agents on its own. It detects which agent CLIs are installed, shows Not detected for missing ones, and connects only the agents you choose; startup reconnects only those. Existing installs keep the agents they had. (#173)
- Window: Owlto opens maximized on first launch and remembers its size, position, and maximized state across restarts and updates. (#174)
- Analytics: release builds send anonymous usage data (installs, launches, feature use, never your messages, code, or files) to PostHog and can read feature flags for A/B tests. Turn it off in Settings → Updates. Dev and local builds send nothing. (#175)

### Fixes

## 2026.11.1600-beta.4

### Highlights

- A new full-screen welcome on first run walks you through connecting coding agents and picking who runs the Router.
- Agents opened from Finder now find CLIs installed with Homebrew or a version manager, such as gh and node.

### Changes

- Onboarding: first run is now a full-screen welcome in the website style, with interactive owls, two steps (connect coding agents, then pick who runs the Router), and a Skip that leaves a setup card on the thread page until anything is configured. (#171)

### Fixes

- Agents: Claude Code, Codex, and Cursor now get the PATH from your login shell, so CLIs installed with Homebrew or a version manager, such as gh and node, are found when Owlto is opened from Finder. (#170)
- Workers: a Claude Code worker no longer ends its turn with an empty report when the session resumes with a leftover background task; its real reply now reaches the Router. (#170)

## 2026.11.1600-beta.3

### Highlights

- Fewer approval cards: in Workspace access, Claude Code and Codex approve safe actions for you.
- Get a notification when a worker needs your approval or answer while Owlto is in the background.

### Changes

- Workers: Workspace access is now "Approve for me": Claude Code auto mode and Codex auto-review approve safe actions, so fewer approval cards reach you. Cursor now offers only Read only and Full access; a saved Cursor Workspace access setting becomes Full access. (#166)
- Requests: the permission card is compact, and under the Doodle skin it matches the website's Needs your OK strip. (#165)
- Workers: Owlto shows a system notification and a dock badge when a worker waits for your approval or answer while the app is in the background; click it to open that worker. Toggle in Router & Workers settings. (#167)

### Fixes

## 2026.11.1600-beta.2

### Highlights

- Pick a project icon from an emoji picker, or upload an image and choose which part to keep.
- A worker's report lists its files and links as numbered references you can open.

### Changes

- Workers: a report's artifacts show as a numbered reference list in the worker panel. Files open with a click, links ask before opening, and notes render as Markdown and fold when long. (#158)
- Workers: a report's note artifact is held to one sentence. The report tool turns down a longer one and asks the worker to write it to a file instead. (#158)
- Projects: the project icon is picked from an emoji picker popover with search and image upload, with a crop step for non-square images; color moved into the picker. (#163)

### Fixes

- Project settings: picking a Cursor model no longer fails with "This request is invalid"; project model lists now save only picked models. (#162)

## 2026.11.1600-beta.1

### Highlights

- See when a worker is busy, and queue or steer messages while it works.
- Claude Code workers can work in your projects and Workspace without asking first.

### Changes

- Workers: the worker panel shows when a worker is working, and messages sent while it is busy wait in a queue until you steer them in or the turn ends. (#156)
- Settings: a project's model lists show picked models as a short numbered list to drag into order, with the rest below as chips (folded with search above ten) grouped by model family. (#159)
- Claude Code workers: read registered projects and the Workspace without asking; Full access now skips every approval. (#160)

### Fixes

- Router: the worker panel's head is now as tall as the app's other top bars, 44px instead of 52px, so their bottom borders line up. (#157)

## 2026.11.1500-beta.4

### Highlights

- Import private GitHub repositories using your Owlto GitHub connection.

### Changes

- GitHub: Install on GitHub now opens the renamed Owlto GitHub app (owlto-dev). (#154)

### Fixes

- Projects: importing a private GitHub repository now clones with your Owlto GitHub connection when git on the computer cannot sign in, and a failed import says why. (#154)

## 2026.11.1500-beta.3

### Highlights

- Try the new Doodle style from the Owlto website, and pick the app logo from a compact picker.
- Notes are now plain Markdown files you can open and edit in any app.

### Changes

- Appearance: new Doodle style matching the Owlto website, with light and dark modes. Switch it in Settings > Appearance. (#150)
- Settings: the app logo row shows the chosen logo with a Change button that opens a picker. (#150)
- Notes: each note is now a Markdown file with YAML frontmatter in ~/Owlto/Notes (or <data root>/notes), and edits made in other apps show up live. Notes saved before this change are not carried over. (#151)

### Fixes

## 2026.11.1500-beta.2

### Highlights

- Give each coding agent its own worker settings, and pick which agents and models each project uses, in order.

### Changes

- Coding agents: each connected agent has its own worker settings; projects can pick and order agents and models, and the Router sees connected agents and project choices. (#146)

### Fixes

- Router thread: the message actions beside a reply stay up while the pointer moves over to them, so they can be clicked. (#145)

## 2026.11.1500-beta.1

### Highlights

- Schedule tasks from a new Automation page, and send pull request follow-ups back to the worker that opened the PR.
- Fold a whole Router turn between two user messages.
- Copy, forward, or save just the text you select in a message.

### Changes

- Automation: schedule tasks hourly, daily, on weekdays, weekly, or monthly from a new Automation page, and let the Router and workers create their own scheduled follow-ups. Failing checks, change requests, conflicts, and new comments on a pull request a worker opened now go back to that worker. (#143)
- Router thread: folding now collapses everything the Router did between two user messages as one block, instead of a single long reply. (#142)

### Fixes

- Router thread: hovering the Router avatar shows the fold toggle, message actions sit right of the text instead of over it, and selecting text in a message shows Copy, Forward, and Save as note for just the selection. (#141)

## 2026.11.1400-beta.5

### Highlights

- Send feedback as a GitHub issue from the title bar.
- Long Router replies fold to four lines.
- Simpler Agents settings, with disconnect for connected agents.

### Changes

- Feedback: a title bar button opens a dialog that files bug reports, feedback, and feature requests as GitHub issues, posting as your connected GitHub account or through a prefilled page in the browser. (#138)
- Router: long replies fold to their first four lines with a toggle under the Router avatar. (#137)
- Agents settings: shorter copy; the account row's button shows the connection, and connected agents can be disconnected (they stay disconnected across restarts until connected again). (#139)

### Fixes

## 2026.11.1400-beta.4

### Highlights

- Message a worker straight from its panel, with images and files.
- The Workspace now shows as a project, and its folders can become projects of their own.
- Mermaid diagrams render in messages and notes.

### Changes

- Workers: message a worker straight from its panel, with a Markdown input, pasted images, and attached files delivered to Claude Code, Codex, and Cursor. (#135)
- Workspace: the Workspace now shows under Projects and on the map with its tasks; workspace folders can become their own projects (with a light prompt for new git repositories) and be merged back, and their past tasks, pull requests, and token usage move with them. (#128)
- Messages: Mermaid code blocks in Router, worker, and note Markdown now render as diagrams, with a code view, copy, and a code fallback when a diagram cannot be drawn. (#132)
- Router: workers the Router sends out now show as one quiet line each, with animated dots while running, instead of a bordered card. (#133)

### Fixes

- Messages: Markdown tables show thin row lines again, and code blocks put the language label above highlighted code. (#134)

## 2026.11.1400-beta.3

### Highlights

- Archive threads from the sidebar, and manage them in Settings > Archives.
- Cards are now called Notes.
- New Experiments page in Settings, starting with a manual Dreaming button.

### Changes

- Threads: archive a thread from the sidebar; Settings > Archives lists archived threads to open, unarchive, or delete for good. (#130)
- Notes: the Cards feature is now called Notes (笔记) in the app, menus, and README. (#126)
- Settings: new Experiments page; its first switch adds a thread bar button that sorts the thread into memory right away. (#129)
- Threads: a sleeping owl animation shows while Dreaming sorts a thread into memory, in the thread, the thread list, and Overview. (#129)
- Settings: on/off settings use a switch instead of a dropdown. (#129)
- Router: the chat title bar now lines up with the worker panel head, and the worker conversation follows new messages with a jump-to-latest button when scrolled up. (#127)

### Fixes

## 2026.11.1400-beta.2

### Highlights

- New Profile page in Settings for your name and avatar.
- The Memory page is split into Memories and Configuration tabs.

### Changes

- Settings: new Profile page for your name and avatar, with a default user owl; connecting GitHub uses your GitHub avatar until you pick one, and the Overview and Router chat show it. (#124)
- Settings: Memory page splits into Memories and Configuration tabs, with a cleaner memory list, filter chips, and a single Export menu. (#122)
- Overview: header shows a Back button and an agents-working count; the title, projects count, and In progress / All filter are gone. (#123)

### Fixes

## 2026.11.1400-beta.1

### Highlights

- The app is now named Owlto. It installs as a new app with its own data, so earlier Owls installs do not update in place.
- The three-owl Trio logo is the default app icon.

### Changes

- App: the product is now named Owlto. The app name, bundle id, data folder (~/.owlto), and visible folders (~/Owlto) all changed with no migration, so earlier installs do not update in place and start with empty data. (#119)
- App logo: the three-owl Trio logo is now the default app icon. (#117)

### Fixes

- Cards: the open card's close button no longer sits under the right sidebar toggle, and the card panel can be dragged wider or narrower by its left edge.

## 2026.11.1300-beta.5

### Highlights

- A new Usage stats page in Settings shows the tokens each agent used per day, cache hit rate, and estimated cost.
- The right sidebar switches between Projects and Cards from icons in its head.

### Changes

- Right sidebar: switch between Projects and Cards from icons in its head; sidebar toggles match the other icons' color. (#112)
- Settings: new Usage stats page shows the tokens each agent used per day, cache hit rate, estimated cost, and a breakdown by agent, model, project, and role. (#114)
- Usage: hovering the sidebar entry shows each agent's tightest limit as a small brand-color bar, a click opens the full panel, and the Usage popover now closes when you click the sidebar. (#111)

### Fixes

- Updates: the update popup's buttons respond to clicks again. (#110)

## 2026.11.1300-beta.4

### Highlights

- A new Usage entry in the sidebar shows how much of each coding agent's plan is left.
- Cards are organized by tag, with tags, boards, and search in top-bar menus.
- The Router's instructions can be edited in Settings.

### Changes

- Cards: organize cards by tag instead of project, and replace the Cards sidebar with top-bar menus for tags, boards, and search. (#105)
- Settings: the Router's instructions can be edited under Router & Workers, with a button to restore the default. (#107)
- Usage: a sidebar entry shows each coding agent's remaining plan quota (Claude Code and Codex 5-hour and weekly windows, extra usage, credits) in its own colors, and says why when an agent cannot report it. (#108)

### Fixes

- Projects sidebar: its open/close button now sits on the sidebar and stays available in every view, including Cards. (#106)

## 2026.11.1300-beta.3

### Highlights

- Settings are easier to scan: one tabbed Agents page, one Router & Workers page, and shorter descriptions.
- Workers report back to the Router through a dedicated report tool and can send progress notes while they work.

### Changes

- Router: workers now report back through an Owls report tool (an MCP server for Claude Code and Cursor, a dynamic tool for Codex) and can send progress notes mid-task; parsing the final message remains the fallback. (#99)
- Settings: coding agents share one Agents page with a tab per agent, Router and worker defaults share one page, and setting descriptions are shorter. (#101)
- Updates: Owls now checks for new versions every 2 hours instead of every 4. (#102)

### Fixes

- Sidebar: tab text stays one color, and the selected tab is marked by its background. (#100)

## 2026.11.1300-beta.2

### Highlights

- Tasks that don't belong to a project start in the workspace folder again instead of failing.

### Changes

### Fixes

- Router: tasks outside any project now start in the workspace folder instead of failing with "Choose a project before starting a task". (#97)

## 2026.11.1300-beta.1

### Highlights

- Worker reports reach the Router in full instead of being cut off at 1,000 characters.
- The Router thread has room below the message box, so a sent message moves to the top of the view.

### Changes

- Router: the thread scrolls past its end so the message box can sit at the top, and a sent message moves to the top of the view. (#95)

### Fixes

- Router: worker reports are no longer silently cut at 1,000 characters; the batch shows up to 2,000 and recall returns the rest. (#93)
- Workers: the Open in menu shows each app's real icon instead of a generic placeholder. (#94)

## 2026.11.1200-beta.3

### Highlights

- Run worker tasks with your local Cursor CLI.
- Open a worker's folder in your editor, Finder, or terminal from the worker panel.
- Tasks without a project run in a workspace folder you can change in Settings.

### Changes

- Chat: Markdown links are blue without an underline, ask in a popover anchored to the link with Copy link and Open, and Cmd-click opens them directly. (#89)
- Router: tasks that do not belong to a project now run in a workspace folder (~/Owls/Workspace by default, changeable in Settings) instead of the only project. (#85)
- Workers: an Open in split button in the worker panel opens the worker's folder in an installed editor, Finder, or terminal (VS Code, Cursor, Zed, Xcode, JetBrains IDEs, Ghostty, and more), shows each app's own icon, and remembers the last choice. (#91)
- Buttons: every button now shows it was pressed, async buttons show a spinner while working, and actions like Check for updates or Export confirm the result. (#86)
- Workers: run worker tasks with your local Cursor CLI through its Agent Client Protocol mode, with a new Settings → Cursor page. (#90)

### Fixes

- Overview: returning to the conversation no longer flashes the map after its exit animation. (#87)
- UI: focus no longer draws a thick black outline on inputs, buttons, and links; keyboard focus uses a soft themed ring. (#88)

## 2026.11.1200-beta.2

### Highlights

- Knowledge cards: save Router replies and worker results as cards, organize them on boards, and attach them to messages.
- A new Pull Requests list shows every pull request agents opened across projects, with merge, review, and CI status.
- The macOS menu bar follows the usual Mac layout.

### Changes

- Menu bar: the macOS menus now follow the usual Mac layout, with Settings and Check for Updates in the Owls menu, new thread and project commands in File, sidebar, Overview, and Pull Requests in View, and documentation and feedback links in Help, in English or Chinese. (#83)
- Cards: save Router replies and worker results as knowledge cards, organize them on boards, and attach them to messages for the Router or a worker. (#80)
- Pull requests: a new list shows every pull request agents opened across projects, with merge state, review, and CI status, filterable by merge state, checks, and project and sortable by what needs attention. (#81)
- UI: corner radii are one step smaller across the app (cards, menus, dialogs, inputs, buttons, composer). (#82)

### Fixes

## 2026.11.1200-beta.1

### Highlights

- A cleaner title bar, wider sidebars that remember their width, and restyled Overview cards with project icons and owl avatars.
- Running workers and Routers show an animated owl typing on a laptop.

### Changes

- Icons: app icons now use IconMCP's thin stroke and are slightly larger, and the sidebar toggles use plain sidebar icons. (#77)
- UI: the title bar drops the Overview status pill and Router details button; both sidebars open wider by default and keep dragged widths; Overview cards use a white surface with project icons and Router/worker owl avatars; Projects sidebar workers show their owl avatar, and running workers and Routers show an animated owl typing on a laptop. (#78)

### Fixes

## 2026.11.1100-beta.4

### Highlights

- The worker panel reads as one conversation that leads with the report, with a change summary that opens a per-file diff.
- New hand-drawn doodle owls for the app icon and the Router, Claude Code, and Codex avatars.

### Changes

- Router: the worker panel is one conversation that leads with the report, tool calls show as one muted line that expands, and a +/− change summary opens a per-file diff. (#75)
- App icon and avatars: the app icon and the Router, Claude Code, and Codex avatars are now hand-drawn doodle owls; Settings offers nine app logos, and a previously chosen logo resets to the new default. (#74)
- Router: worker links in replies are now tags tinted by the worker's status (blue done, green running, amber waiting, red failed, gray queued) that line up with the surrounding text, replacing the underlined link and status dot. (#73)

### Fixes

- Chat: the Forward to a thread and Copy buttons on a message no longer stack on top of each other; they sit side by side in one hover toolbar. (#72)

## 2026.11.1100-beta.3

### Highlights

- Pick a thread's project by typing @ in the editor instead of choosing from a dropdown.

### Changes

- Router: new threads no longer preset a project; type @ in the editor to pick one. (#65)

### Fixes

## 2026.11.1100-beta.2

### Highlights

- Router replies and worker activity show pixel-art owl avatars for the Router, Claude Code, and Codex.
- A popup offers to restart into a downloaded update.

### Changes

- Appearance: light theme now uses a pure white main area and a near-white sidebar instead of light gray. (#66)
- Settings: select dropdowns get an inset chevron and a styled popover with a checkmark. (#68)
- Updates: a bottom-right popup offers to restart into a downloaded update, and can be hidden. (#67)
- Chat: Router replies and worker activity show pixel-art owl avatars, one each for the Router, Claude Code, and Codex. (#69)

### Fixes

## 2026.11.1100-beta.1

### Highlights

- Chat and composer text is larger and easier to read at 16px, with one consistent type and spacing scale across the app.

### Changes

- UI: unified type and spacing scale; chat and composer text is now 16px and app chrome 14px. (#58)

### Fixes

## 2026.11.1000-beta.1

### Highlights

- This beta starts with a fresh database: threads, projects, settings, and memories from earlier versions are not carried over.
- Each project can show an initial, an emoji, or an image as its icon, in a color you choose.
- App icons now share one consistent outline style.

### Changes

- Data: the local database tables no longer use a codex_ prefix. Existing threads, projects, settings, and memories are not carried over, so Owls starts as on a fresh install. (#61)
- Icons: every app icon now uses the IconMCP library with a consistent 1.25px outline, and New thread shows a plus. (#57)
- Projects: each project can show an initial, an emoji, or an image as its icon, in a color you choose, across the Projects sidebar, Settings, and the map. (#62)

### Fixes

- Menus: clicking a menu choice no longer leaves a focus ring on the button that opened it. (#56)

## 2026.11.900-beta.3

### Highlights

- Installing and updating Owls is much faster: the app now ships a few hundred files instead of about 36,000.
- The add-project menu items can be clicked on macOS.

### Changes

- macOS packaging: Keep JavaScript dependencies inside app.asar and stop shipping renderer-only and unused packages, cutting the bundle from about 36,000 files to a few hundred so installing and updating Owls is much faster. (#53)

### Fixes

- Projects: the add-project menu items can be clicked on macOS; the menu no longer sits under the sidebar's window drag region. (#54)

## 2026.11.900-beta.2

### Highlights

- Owls now updates itself: it checks in the background and installs on restart from Settings > Updates, with a stable or beta channel, and most updates download only what changed.
- Projects have their own settings for name, description, worktree branch and remote, branch cleanup, and extra worker instructions.
- The add button opens a menu to open a folder, clone a GitHub repository, or Quick start an empty project.
- Every sidebar resizes by dragging, and Projects move to a right-hand sidebar opened from the title bar.
- Owls now needs macOS 13 or later.

### Changes

- Electron: upgrade to Electron 45 and better-sqlite3 13; Owls now needs macOS 13 or later, and file pickers start from the home folder instead of Downloads. (#51)
- Sidebars: every sidebar resizes by dragging, sidebar actions highlight and show shortcuts only on hover, the logo row is gone, and Projects move to a right-hand sidebar opened from the title bar. Settings get a larger page title, 13px descriptions, and roomier rows. (#47)
- Updates: Owls checks for updates in the background and installs them on restart from Settings > Updates, with a stable or beta channel. Releases ship Sparkle binary delta patches so most updates download only what changed, falling back to the full ZIP. (#51)
- Projects: each project has its own settings for its name and description, the branch and remote its worktrees use, deleting pushed branches when a worker is removed, and extra instructions for workers, including code review and pull request preferences. (#50)
- Projects: the add button opens a menu to open a folder, clone a GitHub repository, or Quick start an empty project, with recent projects below. (#48)

### Fixes

## 2026.11.900-beta.1

### Highlights

- Owls is now a Router you talk to: it sends work to your locally installed Codex or Claude Code as workers, and each worker that changes code gets its own git worktree and branch, so several can work at once.
- Threads are global: start one with Command-N, send work to any project from it, and forward a message or a worker's result to another thread.
- Memory: Owls keeps your preferences and project knowledge from past threads, uses them in new ones, and lets you review, edit, and export them in Settings.
- Worker panels show the pull request and CI checks for a worker's branch.
- This beta starts fresh: data from Owls 2026.9.801 and earlier is not carried over, and it does not update itself.

### Changes

- Runtime: rebuild Owls around locally installed Codex with native account reuse, streaming tasks, approvals, and a fresh workspace database. (#15)
- Runtime: run tasks with your locally installed Claude Code CLI alongside Codex, with an agent picker, native session resume, approvals, and questions. (#16)
- Router: coordinate a project from one conversation with the built-in Owls Router, which dispatches Codex or Claude Code tasks and summarizes their reports, using a model and key you configure in Settings. (#19)
- Router: choose Codex as the Router engine, let the Router follow up with, stop, and list its workers, and stop waking the Router for follow-ups you run in a worker's own task. (#21)
- Router: keep Router messages and worker reports across restarts, offer to resend a batch interrupted by quitting, queue workers beyond the limit, and choose Claude Code as the Router engine. (#20)
- Router: workers that change code now each run in their own git worktree on an owls/<worker> branch, so several can work at once instead of taking turns in your checkout; removed tasks clean up their worktrees, and a worktree with uncommitted changes is kept until you discard it. (#23)
- Router: Owls now opens on your conversation with the Router instead of a task list. Workers appear as a tree behind it: a press of Cmd+J shows every project and worker on one map, with their details, approvals, and direct @ messages one click away. Older tasks stay stored but no longer appear. (#26)
- Router: the overview map now moves with the work. Cmd+J zooms the conversation into its project, dots flow along running branches, reports and your answers travel along the tree, and new workers grow out of their parent. Reduced motion turns all of it off. (#27)
- Router: workers now form a tree under the Router, with titles and parent links; a message to one worker goes straight to it without a Router model call, and workers can be stopped or removed directly. (#25)
- Appearance: Owls has a new sharp owl logo, and Settings lets you switch the Dock icon and in-app logo between the Line, Solid, and Brow styles. (#24)
- Compatibility: flags, the URL scheme, and plugin fallbacks from the app's earliest name are gone. (#34)
- Branding: every Pichu name is now Owls, including the app id, the URL scheme and the data folder. Data in ~/.pichu is not migrated, installed copies need a manual reinstall, and macOS permissions must be granted again. (#33)
- Router: first-run setup is now a guide that picks what runs the Router and its workers, and a thread that needs setup shows a note instead of a card. (#30)
- Router: the home screen is now a thread you write in. The input box is gone, Enter adds a line and Command-Enter sends, projects moved into an expanded sidebar that can hide completely, and the app opens on the editor even with no project. (#30)
- Router: you now reach everything through the Router. Old task entry points are gone, tasks made before the Router stay stored but hidden, every worker report reaches the Router, and the separate worker agent setting is merged into the default agent. (#28)
- Layout: the title bar is shorter, and Settings is more compact, with one control width and tighter rows. (#31)
- Router: the input no longer shows the note about opening only trusted projects. (#36)
- Settings: Settings now fills the window, with tabs on the left and one tab's details on the right, and its links open the tab that fixes the problem. (#36)
- Title bar: the chat title bar no longer shows the Router or project name. (#33)
- Storage: thread items are saved one at a time and load when a thread opens, and the database was reset, so existing local databases must be removed. (#38)
- Sidebar: each project now lists its active workers, and you can fold the list or open a worker from it. (#37)
- Threads: forward a message or a worker's result to another thread to start work from it, and continue on that worker's branch. (#38)
- Threads: threads are now global, you can start a new one with Command-N, and a thread can dispatch work to any project. (#38)
- Worker panels: see the pull request and CI checks for a worker's branch, connecting GitHub through the Owls GitHub app, gh CLI, or a personal access token. (#39)
- Data: the local database is now owls.db; existing owls-codex.db data is not carried over. (#42)
- Memory: Owls now sorts quiet threads into personal and project memories with your Claude Code or Codex, gives new threads the pinned and recent ones, lets the Router search the rest, and adds a Memory tab in Settings to review, edit, pin, delete, and export them. (#40)
- Memory: Dreaming now merges overlapping personal categories and rechecks project knowledge and lessons untouched for 90 days, and Owls archives expired memories and clears old deleted ones on its own each day. (#43)
- Workers: new worker worktrees now live in the visible ~/Owls/worktrees folder instead of the hidden ~/.owls/worktrees; existing worktrees stay where they are. (#44)

### Fixes

- Router: long conversations with the built-in Owls Router keep hitting the model provider's prompt cache instead of resending their full context on every request. (#22)
- Router: the Claude Code Router no longer fails to start workers when a dispatch leaves out optional fields. (#28)
- Router: the Codex Router now ends its turn after dispatching instead of polling for results, and sends one final reply. (#29)
- Title bar: the sidebar toggle works while the sidebar is hidden and stays in one place, lined up with the window controls. (#31)
- Router: writers in the same checkout now wait for each other across threads. (#38)
- Workers: Codex workers in a worktree can now commit to their branch without asking for approval; repository hooks and config stay read-only. (#44)

## 2026.9.801

### Highlights

- Fix a macOS startup crash caused by missing application dependencies.

### Changes

- Branding: use a static waving owl on the home screen and refresh the app icons. (#9)
- Releases: build the selected branch or tagged commit using its app version without requiring an existing tag for manual runs.

### Fixes

- Startup: include required runtime dependencies in macOS releases and reject incomplete app bundles before publishing. (#14)
- macOS packaging: size process and kernel file limits for large app bundles and verify runtime dependencies, signing, and notarization before publishing.
- macOS installers: reserve DMG capacity for signed bundle metadata to prevent out-of-space failures while creating the installer.

## 2026.9.800

### Highlights

- Pichu is now Owls, with existing data and integration identifiers preserved.
- Sign in with your OpenAI subscription and configure local or remote MCP servers.
- Explore token and message usage with daily heatmaps and model comparisons.
- Install signed, notarized macOS releases and choose stable or beta updates in the app.

### Changes

- Branding: rename the app and repository to Owls and refresh the app, home screen, README, and menu bar icons.
- Models: add OpenAI OAuth sign-in, subscription model selection, and GPT Image 2 access without a separate API key.
- Updates: distribute signed and notarized macOS releases through GitHub with in-app stable and beta updates.
- Customize: configure local stdio and remote MCP servers, including protocol-native OAuth support.
- Usage: add token and message analytics with daily heatmaps, model rankings, and bar or line charts.

### Fixes

- Terminals: prevent command polling from ending early when no other event-loop work is active.

## 2026.6.2400

### Highlights

- Initial public release of the Pichu desktop AI workspace.

### Changes

- Ship the current application, website, plugin system, local tooling, and
  documentation as the first version of Pichu.

### Fixes
