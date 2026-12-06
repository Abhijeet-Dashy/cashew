CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`balance` integer DEFAULT 0 NOT NULL,
	`icon` text DEFAULT 'wallet' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `buckets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`monthly_limit` integer DEFAULT 0 NOT NULL,
	`current_spent` integer DEFAULT 0 NOT NULL,
	`reset_day` integer DEFAULT 1 NOT NULL,
	`color` text NOT NULL,
	`icon` text DEFAULT 'tag' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transaction_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`origin_bucket_id` integer,
	`direction` text NOT NULL,
	`original_amount` integer NOT NULL,
	`remaining_amount` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`origin_bucket_id`) REFERENCES `buckets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ledger_person_idx` ON `ledger_entries` (`person_id`);--> statement-breakpoint
CREATE INDEX `ledger_status_idx` ON `ledger_entries` (`status`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `settlements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ledger_entry_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`amount` integer NOT NULL,
	`account_id` integer NOT NULL,
	`bucket_id` integer,
	`account_balance_before` integer NOT NULL,
	`account_balance_after` integer NOT NULL,
	`bucket_remaining_before` integer,
	`bucket_remaining_after` integer,
	`timestamp` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`ledger_entry_id`) REFERENCES `ledger_entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bucket_id`) REFERENCES `buckets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `settlements_entry_idx` ON `settlements` (`ledger_entry_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`user_share_amount` integer,
	`title` text NOT NULL,
	`account_id` integer,
	`to_account_id` integer,
	`bucket_id` integer,
	`to_bucket_id` integer,
	`account_balance_before` integer,
	`account_balance_after` integer,
	`bucket_remaining_before` integer,
	`bucket_remaining_after` integer,
	`timestamp` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`is_split` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bucket_id`) REFERENCES `buckets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_bucket_id`) REFERENCES `buckets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `transactions_timestamp_idx` ON `transactions` (`timestamp`);--> statement-breakpoint
CREATE INDEX `transactions_account_idx` ON `transactions` (`account_id`);--> statement-breakpoint
CREATE INDEX `transactions_bucket_idx` ON `transactions` (`bucket_id`);