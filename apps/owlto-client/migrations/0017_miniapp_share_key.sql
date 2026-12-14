CREATE TABLE `miniapp_share_key` (
	`id` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`secret` text NOT NULL,
	`created_at` text NOT NULL
);
