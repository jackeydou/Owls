CREATE TABLE `peer_threads` (
	`device_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`remote_thread_id` text,
	`origin` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`device_id`, `thread_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `peer_threads_remote` ON `peer_threads` (`device_id`,`remote_thread_id`);--> statement-breakpoint
ALTER TABLE `peer_links` DROP COLUMN `thread_id`;