ALTER TABLE `app_settings` ADD `hide_account_total` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `from_stream_id` integer REFERENCES streams(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `transactions` ADD `to_stream_id` integer REFERENCES streams(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `transactions` ADD `from_stream_amount_before` integer;--> statement-breakpoint
ALTER TABLE `transactions` ADD `from_stream_amount_after` integer;--> statement-breakpoint
ALTER TABLE `transactions` ADD `to_stream_amount_before` integer;--> statement-breakpoint
ALTER TABLE `transactions` ADD `to_stream_amount_after` integer;