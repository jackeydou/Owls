CREATE TABLE `miniapp_grants` (
	`app_id` text NOT NULL,
	`capability` text NOT NULL,
	`granted_at` text NOT NULL,
	PRIMARY KEY(`app_id`, `capability`)
);
--> statement-breakpoint
CREATE TABLE `miniapp_kv` (
	`app_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`app_id`, `key`)
);
