ALTER TABLE `monthly_cycles` ADD `quotas_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE `monthly_cycles`
SET `quotas_json` = COALESCE(
  (SELECT `monthly_plans`.`quotas_json` FROM `monthly_plans` WHERE `monthly_plans`.`id` = `monthly_cycles`.`plan_id`),
  '{}'
);
