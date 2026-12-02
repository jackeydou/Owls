# App Store Connect

Owlto shows a project's App Store Connect app in the right sidebar, so the user
can check builds, send TestFlight builds, and answer reviews without leaving the
app. Agents and the Router have no App Store tools; this is a user surface only.

## Setup

1. Settings → App Store Connect: add an account with the Issuer ID, Key ID, and
   the `.p8` key file from App Store Connect → Users and Access → Integrations.
   The key is checked against Apple before it is saved.
2. Project settings → App Store Connect: turn it on, pick the account and app.
3. The App Store tab appears in the right sidebar once any project has it on.

## Storage

- Accounts live in the `asc_accounts` table of `owlto.db`. The private key is
  encrypted with the same `safeStorage` cipher as other credentials, and is only
  decrypted in the main process for the length of one call. Accounts are not
  synced between Macs.
- An account id is the first 16 hex digits of `sha256(issuerId:keyId)`, so a
  project synced from another Mac finds the same key once it is added there.
- The project link is `ProjectSettings.appStore`
  (`enabled`, `accountId`, `appId`, `appName`, `bundleId`).

## What the panel does

| Section | Reads | Writes (each irreversible one behind a confirmation) |
| --- | --- | --- |
| Builds | last 10 builds, processing and beta states | distribute to groups, What to Test, external Beta App Review |
| TestFlight | beta groups with tester counts | invite a tester to a group |
| App Store review | last 6 versions, chosen build, phased release | new version, submit for review, remove from review, release, pause / resume / finish a phased release |
| Sales | last 7 days of daily Sales and Trends summary reports: downloads, updates, redownloads, in-app purchases, proceeds by currency | none |
| Customer reviews | last 20 reviews with replies | reply, or replace a reply |

**Version editor.** Edit or Details on a version opens a wide dialog over the
app (the sidebar is too narrow for it): build, release after approval
(automatic or manual), phased release, copyright, and per language the
promotional text, description, What's New, keywords, and support and marketing
URLs, plus screenshots by display size. Apple only allows changes while a
version is preparing or rejected; promotional text can change any time. Save
sends only the changed fields.

**Review submissions** use the `reviewSubmissions` API: submit reuses the app's
draft submission for the platform, adds the version as an item if needed, then
sets `submitted`; remove from review sets `canceled` on the open submission
that holds the version.

**Screenshots** upload in Apple's three steps: reserve (`POST appScreenshots`
with name and size), send each part to the upload URLs Apple returns, then
commit with the file's MD5. A failed upload deletes its reservation.
Thumbnails come from the asset's `templateUrl` on Apple's image server.

**Sales** need the account's vendor number (`asc_accounts.vendor_number`, set
on the account in Settings) and a key with the Sales, Finance, or Admin role.
Each day is `GET /v1/salesReports` (DAILY, SALES, SUMMARY, version `1_1`), a
gzip TSV read by its header. Lines count for the app when their Apple
Identifier is the app's id, or their Parent Identifier is the app's SKU
(in-app purchases). Dates are the 7 days before today in Pacific time; a 404
means Apple has no report for that day yet. Published reports are cached in
memory for the run.

**Status notifications.** `AppStoreWatcher` reads builds, versions, and reviews
for each project that has App Store Connect and "Notify me about changes" on
(`ProjectSettings.appStore.notify`, default on) every 5 minutes. The first poll
is a baseline. It notifies when a build leaves processing, a version's state
changes, or a new 1–2 star review arrives, only while no Owlto window has
focus; a click opens that project's App Store panel. Either way the App Store
tab shows a dot until the panel is seen.

Not built: uploading binaries and App Analytics reports (retention,
impressions), which need a report request and a day or two of Apple-side
preparation before any data exists.

## Code

- Main: `apps/owlto-client/src/main/app-store/` (`jwt.ts` ES256 token,
  `client.ts` HTTP and error mapping, `api.ts` builds, TestFlight, and
  reviews, `api-versions.ts` versions and review submissions,
  `api-screenshots.ts`, `api-sales.ts`, `service.ts`, `watcher.ts` status
  polls, `electron.ts` notifications, `ipc.ts`, `store.ts`).
- Shared types and IPC schemas: `apps/owlto-client/src/shared/app-store.ts`.
- Renderer: `apps/owlto-client/src/renderer/src/app-store/`.
- Tests: `apps/owlto-client/tests/admin/app-store.test.mjs`.
