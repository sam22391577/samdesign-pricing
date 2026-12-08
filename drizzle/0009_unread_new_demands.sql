ALTER TABLE `inquiries` ADD `viewed_at` text;
--> statement-breakpoint
UPDATE `inquiries` SET `viewed_at` = COALESCE(`updated_at`, `submitted_at`, CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE INDEX `idx_inquiries_unread` ON `inquiries` (`viewed_at`,`status`);
--> statement-breakpoint
ALTER TABLE `monthly_plans` ADD `viewed_at` text;
--> statement-breakpoint
UPDATE `monthly_plans` SET `viewed_at` = COALESCE(`updated_at`, `created_at`, CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE INDEX `idx_monthly_plans_unread` ON `monthly_plans` (`viewed_at`,`status`);
