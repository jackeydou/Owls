CREATE TABLE `asc_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`issuer_id` text NOT NULL,
	`key_id` text NOT NULL,
	`private_key` text NOT NULL,
	`app_count` integer NOT NULL,
	`vendor_number` text,
	`created_at` text NOT NULL
);
