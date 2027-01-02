import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'
import type { AppSettings, Project, Router, Session, SessionItem } from '../../shared/app.js'
import type { Automation } from '../../shared/automations.js'
import type { Board } from '../../shared/cards.js'
import type { Goal } from '../../shared/goals.js'
import type { Memory, MemoryCategory, MemoryRun } from '../../shared/memory.js'
import type { RouterWorker } from '../../shared/router.js'

export const settingsTable = sqliteTable('settings', {
  id: text('id').primaryKey(),
  value: text('value', { mode: 'json' }).$type<AppSettings>().notNull()
})
/**
 * The device that writes a record (RFC_OWLTO_MULTI_DEVICE 4). Rows from before
 * device ids existed get this device's id on the first start that has one.
 */
const ownerDeviceId = () => text('owner_device_id')
export const projectsTable = sqliteTable('projects', {
  id: text('id').primaryKey(),
  ownerDeviceId: ownerDeviceId(),
  value: text('value', { mode: 'json' }).$type<Project>().notNull()
})
export const sessionsTable = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  ownerDeviceId: ownerDeviceId(),
  updatedAt: text('updated_at').notNull(),
  value: text('value', { mode: 'json' }).$type<Session>().notNull()
})
export const commandsTable = sqliteTable('commands', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  inputHash: text('input_hash').notNull()
})
/**
 * One row holding the change version. Every saved thread and item takes the next
 * value, so a reader can ask for everything after the version it last saw.
 */
export const syncStateTable = sqliteTable('sync_state', {
  id: text('id').primaryKey(),
  rev: integer('rev').notNull()
})
/** This device's identity: one row, created on the first start (RFC_OWLTO_MULTI_DEVICE 7). */
export const localDeviceTable = sqliteTable('local_device', {
  id: text('id').primaryKey(),
  deviceId: text('device_id').notNull(),
  createdAt: text('created_at').notNull()
})
/**
 * Local records changed since the sync service last acknowledged them. One row
 * per record: a new change moves the record to the next `device_seq`, so the log
 * stays as large as the set of records however often they change.
 */
export const syncLogTable = sqliteTable(
  'sync_log',
  {
    kind: text('kind').notNull(),
    recordId: text('record_id').notNull(),
    deviceSeq: integer('device_seq').notNull(),
    acked: integer('acked', { mode: 'boolean' }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.recordId] }),
    uniqueIndex('sync_log_seq').on(table.deviceSeq)
  ]
)
/** Threads: global Router conversations, without their items. */
export const threadsTable = sqliteTable(
  'threads',
  {
    id: text('id').primaryKey(),
    rev: integer('rev').notNull(),
    /** Mirrors `value.deviceId`. */
    ownerDeviceId: ownerDeviceId(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<Router>().notNull()
  },
  (table) => [index('threads_rev').on(table.rev)]
)
/** Thread items, written one at a time so a change never rewrites the conversation. */
export const threadItemsTable = sqliteTable(
  'thread_items',
  {
    threadId: text('thread_id').notNull(),
    itemId: text('item_id').notNull(),
    position: integer('position').notNull(),
    rev: integer('rev').notNull(),
    value: text('value', { mode: 'json' }).$type<SessionItem>().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.threadId, table.itemId] }),
    index('thread_items_position').on(table.threadId, table.position),
    index('thread_items_rev').on(table.threadId, table.rev)
  ]
)
export const workersTable = sqliteTable('workers', {
  id: text('id').primaryKey(),
  routerId: text('router_id').notNull(),
  sessionId: text('session_id').notNull().unique(),
  ownerDeviceId: ownerDeviceId(),
  updatedAt: text('updated_at').notNull(),
  value: text('value', { mode: 'json' }).$type<RouterWorker>().notNull()
})
/** The Owlto engine's model transcript, one pi AgentMessage per row in order. */
export const routerMessagesTable = sqliteTable(
  'router_messages',
  {
    routerId: text('router_id').notNull(),
    seq: integer('seq').notNull(),
    batchId: text('batch_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull()
  },
  (table) => [primaryKey({ columns: [table.routerId, table.seq] })]
)
/** Router model API keys, encrypted with Electron safeStorage before they reach this table. */
export const credentialsTable = sqliteTable('credentials', {
  providerId: text('provider_id').primaryKey(),
  type: text('type').notNull(),
  secret: text('secret').notNull()
})
/** Router Inbox events. `seq` is the global delivery order; `value` holds the event body. */
export const inboxEventsTable = sqliteTable(
  'inbox_events',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    routerId: text('router_id').notNull(),
    status: text('status').notNull(),
    batchId: text('batch_id'),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull()
  },
  (table) => [index('inbox_events_router_status').on(table.routerId, table.status)]
)
/** Router batches: what was sent to the engine, and whether its delivery is known. */
export const routerBatchesTable = sqliteTable(
  'router_batches',
  {
    id: text('id').primaryKey(),
    routerId: text('router_id').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull()
  },
  (table) => [index('router_batches_router_status').on(table.routerId, table.status)]
)
/**
 * Personal memory categories. Deleted ones stay as tombstones so the deletion
 * keeps its `rev` and a late write can follow `mergedInto`.
 */
export const memoryCategoriesTable = sqliteTable(
  'memory_categories',
  {
    id: text('id').primaryKey(),
    rev: integer('rev').notNull(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<MemoryCategory>().notNull()
  },
  (table) => [index('memory_categories_rev').on(table.rev)]
)
/** Memories of both stores. A deleted memory is a tombstone with its text cleared. */
export const memoriesTable = sqliteTable(
  'memories',
  {
    id: text('id').primaryKey(),
    rev: integer('rev').notNull(),
    store: text('store').notNull(),
    projectId: text('project_id'),
    categoryId: text('category_id'),
    kind: text('kind'),
    status: text('status').notNull(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<Memory>().notNull()
  },
  (table) => [
    index('memories_rev').on(table.rev),
    index('memories_scope').on(table.store, table.status)
  ]
)
/** How far Dreaming has read each thread: its item `rev` and its Inbox event `seq`. */
export const memoryCursorsTable = sqliteTable('memory_cursors', {
  threadId: text('thread_id').primaryKey(),
  itemRev: integer('item_rev').notNull(),
  eventSeq: integer('event_seq').notNull(),
  updatedAt: text('updated_at').notNull()
})
/** Dreaming runs, newest last by `created_at`. */
export const memoryRunsTable = sqliteTable(
  'memory_runs',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<MemoryRun>().notNull()
  },
  (table) => [index('memory_runs_created').on(table.createdAt)]
)
/**
 * The index of note files. Each note is a Markdown file in the notes folder;
 * this table maps its id to that file and keeps its change version. A deleted
 * note keeps its row, with no file, as a tombstone.
 */
export const noteFilesTable = sqliteTable(
  'note_files',
  {
    id: text('id').primaryKey(),
    rev: integer('rev').notNull(),
    /** The file name in the notes folder; null once the note is deleted. */
    file: text('file'),
    status: text('status').notNull(),
    updatedAt: text('updated_at').notNull(),
    /** SHA-256 of the file as last read or written, to tell edits made elsewhere. */
    hash: text('hash')
  },
  (table) => [index('note_files_rev').on(table.rev), index('note_files_status').on(table.status)]
)
/** Card whiteboards, each holding where its cards sit. */
export const boardsTable = sqliteTable(
  'boards',
  {
    id: text('id').primaryKey(),
    rev: integer('rev').notNull(),
    status: text('status').notNull(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<Board>().notNull()
  },
  (table) => [index('boards_rev').on(table.rev)]
)
/**
 * Token usage, one row per turn and model as the agent reported it. Local to
 * this device; rows are never edited.
 */
export const usageEventsTable = sqliteTable(
  'usage_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    agent: text('agent').notNull(),
    role: text('role').notNull(),
    model: text('model'),
    projectId: text('project_id'),
    /** Added later; lets a promoted or merged workspace folder take its workers' tokens along. */
    workerId: text('worker_id'),
    input: integer('input').notNull(),
    output: integer('output').notNull(),
    cacheRead: integer('cache_read').notNull(),
    cacheWrite: integer('cache_write').notNull(),
    reasoning: integer('reasoning').notNull(),
    costUsd: real('cost_usd')
  },
  (table) => [index('usage_events_at').on(table.at)]
)
/** Scheduled automations. Local to this device, which is the one that runs them. */
export const automationsTable = sqliteTable('automations', {
  id: text('id').primaryKey(),
  updatedAt: text('updated_at').notNull(),
  value: text('value', { mode: 'json' }).$type<Automation>().notNull()
})
/** Channel goals with their tasks. Local to this device, where the channel runs. */
export const goalsTable = sqliteTable('goals', {
  id: text('id').primaryKey(),
  channelId: text('channel_id').notNull(),
  updatedAt: text('updated_at').notNull(),
  value: text('value', { mode: 'json' }).$type<Goal>().notNull()
})
/** This device's Remote Router key pair: one row; the private key is encrypted with safeStorage. */
export const remoteIdentityTable = sqliteTable('remote_identity', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  secret: text('secret').notNull(),
  createdAt: text('created_at').notNull(),
  /** This device's mailbox on the relay, made when it first allows internet connections. */
  relayMailbox: text('relay_mailbox'),
  /** The relay's host secret for that mailbox, encrypted with safeStorage. */
  relaySecret: text('relay_secret')
})
/**
 * Devices paired for Remote Router. A `client` may drive this device; a `host` is a device
 * this one drives, reached at `host`:`port` or through the relay. Two devices can pair both ways, one row each.
 */
export const remotePeersTable = sqliteTable(
  'remote_peers',
  {
    deviceId: text('device_id').notNull(),
    role: text('role', { enum: ['client', 'host'] }).notNull(),
    name: text('name').notNull(),
    publicKey: text('public_key').notNull(),
    host: text('host'),
    port: integer('port'),
    pairedAt: text('paired_at').notNull(),
    lastSeenAt: text('last_seen_at'),
    /** A host's relay base URL, mailbox, and the ticket this device shows there. */
    relayUrl: text('relay_url'),
    relayMailbox: text('relay_mailbox'),
    relayTicket: text('relay_ticket'),
    /** For a client: the SHA-256 of the relay ticket it was given; the relay stores the same. */
    relayTicketHash: text('relay_ticket_hash'),
    /**
     * Messages left on the relay while the host was away carry a sequence number, so one the
     * relay replays is not run twice. A host keeps the highest it ran from this client; a
     * client keeps the last it used for this host.
     */
    queueSeq: integer('queue_seq').notNull().default(0),
    /** For a client: its APNs token and the key that seals its notifications (encrypted). */
    pushToken: text('push_token'),
    pushKey: text('push_key'),
    pushSandbox: integer('push_sandbox', { mode: 'boolean' }).notNull().default(false),
    /** For a client: whether it may use this Mac. Off keeps the pairing but turns it away. */
    allowed: integer('allowed', { mode: 'boolean' }).notNull().default(true),
    /**
     * False for a Mac that paired on its own through the relay account until the user compares
     * the safety code on both Macs; pairings the user made by code start out checked.
     */
    verified: integer('verified', { mode: 'boolean' }).notNull().default(true)
  },
  (table) => [primaryKey({ columns: [table.deviceId, table.role] })]
)
/**
 * Cross-device collaboration: paired Macs whose Routers may message each other. One row per
 * other device, kept on both sides and made on its own. `permission` is what that device may
 * do here. `state` is always `active` now; older builds asked and accepted first.
 */
export const peerLinksTable = sqliteTable('peer_links', {
  deviceId: text('device_id').primaryKey(),
  name: text('name').notNull(),
  state: text('state', { enum: ['outgoing', 'incoming', 'active'] }).notNull(),
  permission: text('permission', {
    enum: ['off', 'projects', 'conversation', 'trusted']
  }).notNull(),
  /** The other Mac's relay mailbox when the relay account introduced them. */
  mailbox: text('mailbox'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})
/**
 * Threads paired across Macs: messages, asks, and replies between a thread here and its
 * partner on another Mac go back and forth between those two threads only. A thread that
 * reached out first is paired before the other Mac names its partner.
 */
export const peerThreadsTable = sqliteTable(
  'peer_threads',
  {
    deviceId: text('device_id').notNull(),
    threadId: text('thread_id').notNull(),
    /** The partner thread on that Mac; null until that Mac first writes back. */
    remoteThreadId: text('remote_thread_id'),
    /** `local`: this thread reached out first. `remote`: the other Mac's thread did. */
    origin: text('origin', { enum: ['local', 'remote'] }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.threadId] }),
    uniqueIndex('peer_threads_remote').on(table.deviceId, table.remoteThreadId)
  ]
)
/** Peer envelopes waiting for the other device to confirm it stored them. */
export const peerOutboxTable = sqliteTable(
  'peer_outbox',
  {
    id: text('id').primaryKey(),
    deviceId: text('device_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('peer_outbox_device').on(table.deviceId, table.createdAt)]
)
/** Asks this device sent (`out`) or received (`in`), so replies and reconnects find them. */
export const peerAsksTable = sqliteTable('peer_asks', {
  id: text('id').primaryKey(),
  direction: text('direction', { enum: ['out', 'in'] }).notNull(),
  deviceId: text('device_id').notNull(),
  /** `out`: the thread that asked. `in`: the thread that shows the ask. */
  routerId: text('router_id').notNull(),
  status: text('status', {
    enum: ['sent', 'delivered', 'approval', 'running', 'done', 'declined', 'failed', 'cancelled']
  }).notNull(),
  text: text('text').notNull(),
  /** The project on the receiving Mac the ask is about, as the asking Router named it. */
  projectId: text('project_id'),
  /** `in`: the final reply sent, kept so a reconnect can send it again. */
  reply: text('reply', { mode: 'json' }).$type<unknown>(),
  /** `in`: workers this Mac's Router started or messaged for the ask; answered once they finish. */
  workers: text('workers', { mode: 'json' }).$type<string[]>().notNull().default([]),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})
/** Envelope ids already handled, so a resent one is confirmed but not run twice. */
export const peerSeenTable = sqliteTable('peer_seen', {
  id: text('id').primaryKey(),
  deviceId: text('device_id').notNull(),
  at: text('at').notNull()
})
/**
 * App Store Connect accounts (team API keys) added on this Mac. The .p8 key is encrypted with
 * safeStorage; the table is never synced, so each Mac adds its accounts itself.
 */
export const ascAccountsTable = sqliteTable('asc_accounts', {
  /** Derived from the issuer and key ids, so the same key added on two Macs gets the same id. */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  issuerId: text('issuer_id').notNull(),
  keyId: text('key_id').notNull(),
  privateKey: text('private_key').notNull(),
  appCount: integer('app_count').notNull(),
  createdAt: text('created_at').notNull()
})
/**
 * Each mini app's own saved data (`owlto.storage`), by app id and key; values are JSON text.
 * Local to this Mac and never synced: the app folders are not synced either.
 */
export const miniappKvTable = sqliteTable(
  'miniapp_kv',
  {
    appId: text('app_id').notNull(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [primaryKey({ columns: [table.appId, table.key] })]
)
/**
 * What the user allowed a mini app to use, such as `ai` or `selection`. Only allowed grants are
 * saved.
 */
export const miniappGrantsTable = sqliteTable(
  'miniapp_grants',
  {
    appId: text('app_id').notNull(),
    capability: text('capability', { enum: ['ai', 'insert', 'screen', 'selection'] }).notNull(),
    grantedAt: text('granted_at').notNull()
  },
  (table) => [primaryKey({ columns: [table.appId, table.capability] })]
)
/** One mini app's own settings: its agent and model, AI limits, and approved hosts. */
export const miniappSettingsTable = sqliteTable('miniapp_settings', {
  appId: text('app_id').primaryKey(),
  aiProvider: text('ai_provider', { enum: ['codex', 'claude-code', 'cursor', 'antigravity'] }),
  aiModel: text('ai_model'),
  perMinute: integer('per_minute').notNull(),
  perDay: integer('per_day').notNull(),
  /** JSON array of the declared hosts the user approved. */
  hosts: text('hosts').notNull(),
  /** The global hotkey, as an Electron accelerator; null for none. */
  hotkey: text('hotkey'),
  updatedAt: text('updated_at').notNull()
})
/** Finished `owlto.ai` calls, for each app's call log and its rate limits. */
export const miniappAiCallsTable = sqliteTable(
  'miniapp_ai_calls',
  {
    id: text('id').primaryKey(),
    appId: text('app_id').notNull(),
    method: text('method', { enum: ['ai.complete', 'ai.json'] }).notNull(),
    agent: text('agent', { enum: ['codex', 'claude-code', 'cursor', 'antigravity'] }).notNull(),
    model: text('model'),
    startedAt: text('started_at').notNull(),
    durationMs: integer('duration_ms').notNull(),
    status: text('status', { enum: ['ok', 'error'] }).notNull(),
    error: text('error'),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    costUsd: real('cost_usd')
  },
  (table) => [index('miniapp_ai_calls_app_started').on(table.appId, table.startedAt)]
)
/**
 * This Mac's key for signing mini apps it shares: an Ed25519 key pair, one row. The private
 * key is stored only encrypted with safeStorage. It is not the Remote Router key.
 */
export const miniappShareKeyTable = sqliteTable('miniapp_share_key', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  secret: text('secret').notNull(),
  createdAt: text('created_at').notNull()
})
