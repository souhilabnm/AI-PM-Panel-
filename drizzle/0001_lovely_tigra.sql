ALTER TABLE `prices` ADD `origin` text DEFAULT 'profile' NOT NULL;--> statement-breakpoint
ALTER TABLE `spans` ADD `external_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `spans_external_idx` ON `spans` (`trace_id`,`external_id`);