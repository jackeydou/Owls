CREATE TABLE `peer_asks` (
	`id` text PRIMARY KEY NOT NULL,
	`direction` text NOT NULL,
	`device_id` text NOT NULL,
	`router_id` text NOT NULL,
	`status` text NOT NULL,
	`text` text NOT NULL,
	`project_id` text,
	`reply` text,
	`workers` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `peer_links` (
	`device_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`state` text NOT NULL,
	`permission` text NOT NULL,
	`thread_id` text,
	`mailbox` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `peer_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`value` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `peer_outbox_device` ON `peer_outbox` (`device_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `peer_seen` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`at` text NOT NULL
);
