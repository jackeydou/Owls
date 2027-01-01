# AGENTS.md — Owlto iOS

The iPhone app for Remote Router: it pairs with a Mac running Owlto and drives that
Mac's Router. The Mac keeps all data and runs every worker; the phone only relays
messages and shows state. Nothing about threads is stored on the phone. Notes are the
exception that is not the Mac's: the Notes tab reads and writes the Markdown files in
Owlto's iCloud container, the same ones the Mac uses when iCloud sync is on
(`docs/NOTES_ICLOUD.md`). Like Notes on the Mac, the tab is opt-in: it shows only while
Settings → Features → Notes is on (`NotesTab` in `UI/Dock.swift`, kept on the phone, off by
default).

## Layout

- `Owlto.xcodeproj` — hand-maintained project using file-system synchronized groups:
  any file added under `Owlto/`, `OwltoTests/`, `OwltoUITests/`, `OwltoNotify/`, or
  `Shared/` joins its target automatically, so the project file rarely changes. Keep it
  that way; do not add per-file references.
- `OwltoNotify/` — the Notification Service Extension. A paired Mac sends pushes through
  the relay sealed with a key only the phone holds; the extension opens them
  (`PUSH_FALLBACK_*` in `Localizable.xcstrings` is what shows if it cannot).
- `Shared/` — code in both the app and the extension (`PushShared.swift`: the push key
  in the `group.app.owlto.mobile` keychain group, and opening a sealed push). Push,
  the app group, and the extension need a development team set in Signing.
- `Owlto/Remote/` — the protocol client. It must match
  `apps/owlto-client/src/main/remote/*` byte for byte:
  - `RemoteCrypto.swift`, `OwltoScrypt.c` ↔ `crypto.ts` (X25519, HKDF-SHA256,
    scrypt N=2^15, AES-256-GCM with a counter nonce)
  - `FrameSocket.swift` ↔ `frames.ts` (4-byte big-endian length prefix)
  - `RelaySocket.swift` ↔ `relay.ts` (relay hellos, 1-byte chunk headers, rendezvous
    lookup, queue drops; the relay's own protocol is in `packages/owlto-relay`)
  - `Deflate.swift` ↔ the `deflate` cap in `handshake.ts` (raw deflate before sealing)
  - `SealedQueue.swift`, `Shared/PushShared.swift` ↔ `sealed.ts`
  - `Handshake.swift` ↔ `handshake.ts` (`hs1`/`hs2`, sealed `hello`/`welcome`)
  - `RpcConnection.swift` ↔ `rpc.ts` (`req`/`res`/`event`/`ping`/`pong`)
  - `RemoteHub.swift` ↔ `client.ts` (one link per paired Mac, reconnect backoff)
- `Owlto/Model/` — lenient `Decodable` mirrors of `shared/app.ts` and
  `shared/router.ts`. Decode only what the phone shows; unknown enum values map to
  an `unknown`/`other` case so a newer Mac still decodes.
- `Owlto/Notes/` — notes in iCloud: `NoteFile.swift` reads and writes note files the way
  `packages/owlto-sdk/src/core/cards/note-file.ts` does; `NotesStore.swift` watches the
  container's `Documents/Notes`. `NoteAssets.swift` reads a note's files in
  `Notes/assets/<noteId>/` for `::html` pages, which `UI/NoteHTMLView.swift` shows in a
  locked-down WKWebView (`docs/NOTE_DIRECTIVES.md`). `Owlto-Info.plist` (merged into the generated Info.plist)
  holds the `NSUbiquitousContainers` keys that show the "Owlto" folder in Files.
- `Owlto/UI/` — SwiftUI screens. Colors come from `Theme.swift`, which mirrors the
  desktop tokens in `assets/main.css` and, for the Hand-drawn skin (key `doodle`), `skin-doodle.css`,
  light and dark. `Skin.swift` holds
  the phone's own Style setting (Settings → Style; Standard is the default) and the shared surfaces (`owlCard`,
  `StatusText`, `SectionLabel`); a skin changes colors, outlines, shadows, and title
  fonts, never layout, so new UI should use those helpers instead of hand-drawn strokes.
  ```mermaid fences (`MarkdownBlock.mermaid`, closed fences only) are drawn by
  `UI/MermaidView.swift` with Pele, the Mac's renderer, in a web view that loads nothing
  but `Owlto/Mermaid/pele.global.js`. That file is a copy of `pele/dist/pele.global.js`
  at the version `apps/owlto-client/package.json` pins (MIT, `Pele-LICENSE.txt`); copy it
  again when the desktop bumps Pele.
  `Typography.swift` has JetBrains Mono for small facts and Hand-drawn's Caveat Brush (a TTF
  made from the desktop's `caveat-brush.woff2`), in `Owlto/Fonts` with their Open Font
  License texts, registered at first use.
  `OwlAvatar.swift` shows the painted owls through `HandDrawnOwl.swift` in every skin: the
  art in `Owlto/HandDrawn`, copied from the desktop's `resources/hand-drawn` and
  `resources/owl-avatars/working/hand-drawn`.
- Navigation: `RootView` is a `TabView` with the system tab bar hidden. Each tab's first
  page carries its own header (`PageHeader`, and on Threads and Needs You the device chip, `DeviceHead`) and the
  dock (`Dock.swift`, added with `.dock()`, or `.dock { … }` for a message field above it;
  icons only, each with its name as the accessibility label; it sinks partly into the home
  indicator's strip and on iOS 26 and later stands in a `safeAreaBar`, so the page blurs and fades under it with the system scroll edge effect; earlier systems get the frosted `BottomBackdrop`), so a pushed page covers the dock with its
  own bottom bar; do not show or hide the dock from page lifecycle events. Every page
  inside the tab view needs `.withoutSystemTabBar()`; `owltoDestinations()` adds it.
  Settings (`SettingsView.swift`: devices, style, theme) is a sheet opened by
  `SettingsButton`. `Roost.swift` is the night sky on Threads: the workers that are
  running or waiting, in one row, opening the list of all of them.
- Several Macs: the app shows one Mac at a time, the one the device chip at the top of
  Threads and Needs You names (`UI/DevicePicker.swift`; `selectedHostId`, saved on the
  phone), because a message has to name the Mac it goes to. Threads, Needs You, the dock's
  badge, and a new thread all follow it; the chip's dot says another Mac has something
  waiting, and its sheet lists every Mac (`Model/Fleet.swift`). A device's glyph and color
  come from `Model/DeviceIcon.swift`, the Mac's `defaultDeviceIcon`; icons the user picks
  on a Mac do not reach the phone. Asks between Macs (`peerAsks`, `resolvePeerAsk`) are
  loaded per Mac and joined by id in `Model/PeerAsks.swift`; `UI/BetweenDevicesView.swift`
  and `UI/PeerRequestCard.swift` show them.
- Relay tag: test builds (Xcode debug runs and TestFlight, told apart from App Store
  installs by `AppTransaction`'s environment) tag each Mac in Settings and the device
  sheet with the relay its saved route uses (`UI/RelayTag.swift`), since a phone follows
  whichever relay the Mac's invite named. App Store builds never show it.
- Single-thread Macs: a Mac that runs one conversation (its Settings → Features) says so
  in its snapshot (`singleThread`) and with a `conversation-mode` event; the phone has no
  switch of its own and shows each Mac the way it runs. The phone keeps the last mode
  each Mac reported (`ConversationModeCache` in `Model/HostStore.swift`), so the tab opens
  in that layout before the snapshot arrives. Such a Mac's Threads tab is
  `UI/SingleConversationView.swift`: its inbox and latest 5 threads (5 more each time the
  list nears its top, loaded side by side and drawn together once all are in) merged in time order
  (`Model/MergedConversation.swift`, as `router/single-thread.ts` on the desktop), a wavy
  divider between threads, the message router's question as buttons, and one message field
  above the dock, with no + (`NewButton`, which elsewhere floats at the bottom right above
  the dock). Messages go to the inbox (`createThread` without a
  project returns it).
- Channels: a single-thread Mac's channels (a channel is an inbox record with `channel`,
  its threads carry `channelId`) sit in a row under the device chip (`UI/ChannelStrip.swift`):
  the main conversation, each `#` channel in the order made (`HostStore.channels`), and +.
  The row picks what `SingleConversationView` merges (`MergedConversation.threads` with a
  `channelId`) and where its messages go (the channel's own inbox). Tapping the channel shown
  opens its menu: rename and new names are typed in the pill (`updateChannel`,
  `createChannel` with the Mac's greeting), Instructions opens a sheet, Archive takes the
  threads along, Delete asks first (`deleteChannel`, refused for any other thread).
  A channel with open goals (`Model/Goals.swift`, `docs/CHANNEL_GOALS.md`) shows the Goals
  bar under the row (`UI/GoalsView.swift`); its sheet starts drafts, finishes the user's
  tasks, and answers the agent's proposals through `goalAct`. `HostStore.goals` holds the
  channels the user opened, read with `goals` and again on the Mac's `goals` event.

## Resizable layout (iPhone Duo, iPad)

Layouts follow size classes and the space offered, never the device model, idiom, or
orientation. Threads is a `NavigationSplitView`: two columns when the width is regular
(iPad, an open iPhone Duo), one stack when compact, with the list column sized to an
iPhone Duo's hinge (`reservedRegions(kind: .division)`) when there is room. With the
iOS 27.1 SDK the system moves bars into a vertical column at the side in most Duo
poses; that column is the safe area's inset on that edge (84 points on the trailing edge
of a Duo, closed or open), and nothing sits above the page. `Dock.swift` then stands the
dock in that column (`sideDock()` on the tabs, read through `\.sideDock`), and pages drop
their own dock and Settings button. `Adaptive.swift` has the readers: `BarEdgeReader` for
the bar's edge, `ColumnSplit` for where two columns meet (the hinge when it runs top to
bottom), `FoldBelow` for a hinge across the view (half open and turned), which
`ThreadView` uses to keep the conversation above the hinge and the composer and
`FoldDeck` below it, and `bottomBar` for composers, which stay horizontal content rather
than toolbars. While the hinge is active the system ends a split view's list on it and
starts the detail past it; do not pad for it again. Keep toolbar items as plain symbol
buttons instead of "More" menus; the system folds them into its own overflow menu.
Check layout changes in an iPhone Duo
simulator, which needs the `iOS-27-2-iPhone19-4` runtime (the plain iOS 27.2 runtime
cannot create one), in the closed, open, and half-open poses. iPhone stays portrait
only; the Duo's inner display and iPad rotate regardless.

## Protocol changes

The wire format is shared with the desktop app. When `REMOTE_PROTOCOL`, a remote
method in `remoteMethodSchemas`, a handshake message, or a crypto parameter changes
in `apps/owlto-client`, change the Swift side in the same MR and regenerate the test
vectors in `OwltoTests/RemoteProtocolTests.swift` with Node's `crypto` (each test
names the Node call that produced its value). The host re-validates every request
with the desktop's zod schemas, so request params must match them exactly
(`routerId`, `sessionId`, and `requestId` are UUIDs; `interruptRouter` takes a bare
router id).

## Build and test

`xcodebuild` breaks under some interactive shell environments on this team's
machines (the build service exits with "The Xcode build system has terminated").
Run it with a clean environment:

```bash
env -i HOME="$HOME" PATH=/usr/bin:/bin:/usr/sbin:/sbin USER="$USER" xcodebuild -project apps/owlto-ios/Owlto.xcodeproj -scheme Owlto -destination 'platform=iOS Simulator,name=iPhone 17 Pro' test
```

The unit tests cover crypto interop with the Mac, address and code parsing, event
decoding, timeline grouping, diff parsing, and note files written by the Mac.
`OwltoUITests` skips itself unless a dev host is given (below).

## Dev host

`scripts/dev-host.mjs` runs the desktop app's real Remote Router host
(`RemoteService`) with a scripted Router and sample threads, so the phone can be
developed without a configured Mac. It loads the desktop's built main-process code:

```bash
pnpm --filter owlto-client build
```

```bash
node apps/owlto-ios/scripts/dev-host.mjs --port 47330
```

It prints a pairing code; pair the simulator with `127.0.0.1:47330`. To try the relay,
run a local one (`pnpm --filter @owlto/relay serve -- --port 8790`) and pass
`--relay ws://127.0.0.1:8790`: the dev host then also prints an invite (paste it in the
code field) and a relay code. Typed relay codes are looked up on `defaultRelayURL`
(`RelaySocket.swift`), so test those against the deployed debug relay. Port 47320 is
left free for a real Owlto running on the same Mac. To try several Macs, run one dev host
per Mac, each with its own `--port` and `--data`, a `--name`, and a `--peer <deviceId>:<name>` for each
other Mac (the device id is printed at start); each host seeds asks with its peers. Pair
the phone with all of them at once with comma-separated `-OwltoDevPairAddress` and
`-OwltoDevPairCode` values. `--single-thread` runs the host in single-thread mode: new
messages go to an inbox, and a seeded `#design` channel holds one thread and two goals; the channel
methods answer only once the remote protocol carries them. Debug builds accept launch
arguments for driving the app without taps (see `Owlto/App/DevLaunch.swift`), and
the UI flow test runs against a freshly started dev host:

```bash
env -i HOME="$HOME" PATH=/usr/bin:/bin:/usr/sbin:/sbin USER="$USER" TEST_RUNNER_OWLTO_DEV_HOST=127.0.0.1:47330 TEST_RUNNER_OWLTO_DEV_CODE=ABCD-EFGH xcodebuild -project apps/owlto-ios/Owlto.xcodeproj -scheme Owlto -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -only-testing:OwltoUITests test
```

## Copy

All user-facing text, including accessibility labels, is English in code with
Simplified Chinese in `Owlto/Localizable.xcstrings`; reuse the desktop's wording
(`apps/owlto-client/src/renderer/src/**/i18n*.ts`) where the same idea appears.
After adding strings, build and check that every key the compiler extracted
(`*.stringsdata` in DerivedData) has a `zh-Hans` entry.
