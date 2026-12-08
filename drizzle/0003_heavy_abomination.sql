ALTER TABLE `categories` ADD `parent_category_id` integer REFERENCES categories(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `streams` ADD `start_date` integer;--> statement-breakpoint
ALTER TABLE `streams` ADD `end_date` integer;
