CREATE TABLE `app_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`display_name` text DEFAULT 'Abhijeet' NOT NULL,
	`cycle_reset_day` integer DEFAULT 1 NOT NULL,
	`surface_theme` text DEFAULT 'amoled' NOT NULL,
	`accent_color` text DEFAULT '#F5F5F5' NOT NULL,
	`haptics_enabled` integer DEFAULT true NOT NULL,
	`show_impact_toast` integer DEFAULT true NOT NULL,
	`stack_front_order` text DEFAULT 'first' NOT NULL,
	`default_account_mode` text DEFAULT 'last_used' NOT NULL,
	CONSTRAINT "app_settings_single_row" CHECK("app_settings"."id" = 1),
	CONSTRAINT "app_settings_reset_day" CHECK("app_settings"."cycle_reset_day" BETWEEN 1 AND 28)
);

--> statement-breakpoint
INSERT OR IGNORE INTO `app_settings` (`id`) VALUES (1);
