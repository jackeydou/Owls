CREATE TABLE `miniapp_ai_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`app_id` text NOT NULL,
	`method` text NOT NULL,
	`agent` text NOT NULL,
	`model` text,
	`started_at` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`status` text NOT NULL,
	`error` text,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cost_usd` real
);
--> statement-breakpoint
CREATE INDEX `miniapp_ai_calls_app_started` ON `miniapp_ai_calls` (`app_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `miniapp_settings` (
	`app_id` text PRIMARY KEY NOT NULL,
	`ai_provider` text,
	`ai_model` text,
	`per_minute` integer NOT NULL,
	`per_day` integer NOT NULL,
	`hosts` text NOT NULL,
	`updated_at` text NOT NULL
);
