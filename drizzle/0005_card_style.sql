ALTER TABLE `accounts` ADD `card_color` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `card_finish` text DEFAULT 'vibrant_matte' NOT NULL;--> statement-breakpoint
ALTER TABLE `streams` ADD `card_color` text;--> statement-breakpoint
ALTER TABLE `streams` ADD `card_finish` text DEFAULT 'vibrant_matte' NOT NULL;--> statement-breakpoint
UPDATE `categories` SET `color` = '#FF8C42' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'food' AND upper(`color`) = '#E89B72';--> statement-breakpoint
UPDATE `categories` SET `color` = '#F45B93' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'shopping' AND upper(`color`) = '#E07A9A';--> statement-breakpoint
UPDATE `categories` SET `color` = '#4F9DFF' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'travel' AND upper(`color`) = '#7C9CE5';--> statement-breakpoint
UPDATE `categories` SET `color` = '#8B7BFF' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'bills & subs' AND upper(`color`) = '#8E8AE8';--> statement-breakpoint
UPDATE `categories` SET `color` = '#2ED48F' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'health' AND upper(`color`) = '#6BC497';--> statement-breakpoint
UPDATE `categories` SET `color` = '#78909C' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'balance correction' AND upper(`color`) = '#94A3B8';--> statement-breakpoint
UPDATE `categories` SET `color` = '#C084FC' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'grooming' AND upper(`color`) = '#B892E6';--> statement-breakpoint
UPDATE `categories` SET `color` = '#F5B73B' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'entertainment' AND upper(`color`) = '#E5B567';--> statement-breakpoint
UPDATE `categories` SET `color` = '#38BDF8' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'laundry' AND upper(`color`) = '#6BB8D6';--> statement-breakpoint
UPDATE `categories` SET `color` = '#2DD4BF' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'work' AND upper(`color`) = '#5FB3A1';--> statement-breakpoint
UPDATE `categories` SET `color` = '#F4A261' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'misc' AND upper(`color`) = '#B8A898';--> statement-breakpoint
UPDATE `categories` SET `color` = '#FF8C42' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'food' AND upper(`color`) = '#9DB8A3';--> statement-breakpoint
UPDATE `categories` SET `color` = '#4F9DFF' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'travel' AND upper(`color`) = '#B3A7D6';--> statement-breakpoint
UPDATE `categories` SET `color` = '#F4A261' WHERE `parent_category_id` IS NULL AND lower(trim(`name`)) = 'misc' AND upper(`color`) = '#D6C2A0';
