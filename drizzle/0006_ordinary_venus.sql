ALTER TABLE `monthly_cycles` ADD `status` text;--> statement-breakpoint
CREATE INDEX `idx_monthly_cycles_status` ON `monthly_cycles` (`status`);