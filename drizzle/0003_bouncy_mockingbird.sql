CREATE TABLE `monthly_cycles` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`month` text NOT NULL,
	`usage_json` text DEFAULT '{}' NOT NULL,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`paid_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `monthly_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_monthly_cycles_plan_month` ON `monthly_cycles` (`plan_id`,`month`);--> statement-breakpoint
CREATE INDEX `idx_monthly_cycles_month` ON `monthly_cycles` (`month`);--> statement-breakpoint
CREATE INDEX `idx_monthly_cycles_payment` ON `monthly_cycles` (`payment_status`);--> statement-breakpoint
CREATE TABLE `monthly_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`inquiry_id` text,
	`client_name` text NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`plan_name` text NOT NULL,
	`monthly_fee` integer DEFAULT 0 NOT NULL,
	`start_month` text NOT NULL,
	`end_month` text,
	`payment_day` integer DEFAULT 5 NOT NULL,
	`quotas_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_monthly_plans_status` ON `monthly_plans` (`status`);--> statement-breakpoint
CREATE INDEX `idx_monthly_plans_client_name` ON `monthly_plans` (`client_name`);--> statement-breakpoint
CREATE TABLE `monthly_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`cycle_month` text NOT NULL,
	`title` text NOT NULL,
	`service` text DEFAULT '其他' NOT NULL,
	`due_date` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `monthly_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_monthly_tasks_plan_month` ON `monthly_tasks` (`plan_id`,`cycle_month`);--> statement-breakpoint
CREATE INDEX `idx_monthly_tasks_status` ON `monthly_tasks` (`status`);--> statement-breakpoint
CREATE INDEX `idx_monthly_tasks_due_date` ON `monthly_tasks` (`due_date`);