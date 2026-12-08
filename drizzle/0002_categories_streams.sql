ALTER TABLE `buckets` RENAME TO `categories`;--> statement-breakpoint
ALTER TABLE `categories` ADD `monthly_limit_new` integer;--> statement-breakpoint
UPDATE `categories` SET `monthly_limit_new` = CASE WHEN `monthly_limit` = 0 THEN NULL ELSE `monthly_limit` END;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `monthly_limit`;--> statement-breakpoint
ALTER TABLE `categories` RENAME COLUMN `monthly_limit_new` TO `monthly_limit`;--> statement-breakpoint
ALTER TABLE `transactions` RENAME COLUMN `bucket_id` TO `category_id`;--> statement-breakpoint
ALTER TABLE `transactions` RENAME COLUMN `to_bucket_id` TO `to_category_id`;--> statement-breakpoint
ALTER TABLE `transactions` RENAME COLUMN `bucket_remaining_before` TO `category_remaining_before`;--> statement-breakpoint
ALTER TABLE `transactions` RENAME COLUMN `bucket_remaining_after` TO `category_remaining_after`;--> statement-breakpoint
ALTER TABLE `ledger_entries` RENAME COLUMN `origin_bucket_id` TO `origin_category_id`;--> statement-breakpoint
ALTER TABLE `settlements` RENAME COLUMN `bucket_id` TO `category_id`;--> statement-breakpoint
ALTER TABLE `settlements` RENAME COLUMN `bucket_remaining_before` TO `category_remaining_before`;--> statement-breakpoint
ALTER TABLE `settlements` RENAME COLUMN `bucket_remaining_after` TO `category_remaining_after`;--> statement-breakpoint
DROP INDEX `transactions_bucket_idx`;--> statement-breakpoint
CREATE INDEX `transactions_category_idx` ON `transactions` (`category_id`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `monthly_spending_limit` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `current_month_spent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `cycle_started_at` integer;--> statement-breakpoint
CREATE TABLE `streams` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`amount` integer NOT NULL,
	`target_account_id` integer NOT NULL,
	`recurrence` text NOT NULL,
	`expected_day` integer,
	`last_received_at` integer,
	`is_completed` integer DEFAULT false NOT NULL,
	`color` text NOT NULL,
	`icon` text DEFAULT 'cash' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`target_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
ALTER TABLE `transactions` ADD `stream_id` integer REFERENCES streams(id) ON DELETE set null;
