ALTER TABLE `inquiries` ADD `delivery_due_date` text;--> statement-breakpoint
ALTER TABLE `inquiries` ADD `payment_status` text DEFAULT 'unpaid' NOT NULL;