CREATE TABLE `annotations` (
	`trace_id` text PRIMARY KEY NOT NULL,
	`label` text,
	`note` text,
	`tags` text,
	`review` text,
	`reasons` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `config_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`version` text NOT NULL,
	`content` text NOT NULL,
	`note` text,
	`active` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `eval_results` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text,
	`trace_id` text,
	`case_id` text,
	`check` text NOT NULL,
	`passed` integer,
	`detail` text,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `eval_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text,
	`model` text,
	`prompt_version` text,
	`guardrails_version` text,
	`test_set_version` text,
	`status` text,
	`total` integer,
	`done_count` integer,
	`customer` text,
	`customer_model` text,
	`summary` text,
	`started_at` text NOT NULL,
	`ended_at` text
);
--> statement-breakpoint
CREATE TABLE `failure_tags` (
	`name` text PRIMARY KEY NOT NULL,
	`description` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `guardrail_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`applies_to` text NOT NULL,
	`config` text NOT NULL,
	`origin` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `imports` (
	`id` text PRIMARY KEY NOT NULL,
	`way` text NOT NULL,
	`format` text NOT NULL,
	`file_name` text,
	`status` text NOT NULL,
	`report` text,
	`started_at` text NOT NULL,
	`ended_at` text
);
--> statement-breakpoint
CREATE TABLE `judge_criteria` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`rubric` text NOT NULL,
	`examples` text,
	`version` integer DEFAULT 1 NOT NULL,
	`origin` text NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`agreement` real,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `metrics_config` (
	`metric` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`threshold` real,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`model` text NOT NULL,
	`input` real NOT NULL,
	`output` real NOT NULL,
	`cache_read` real,
	`cache_write` real,
	`long_prompt_above` integer,
	`long_prompt_multiplier` real,
	`effective_from` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `spans` (
	`id` text PRIMARY KEY NOT NULL,
	`trace_id` text NOT NULL,
	`parent_id` text,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`provider` text,
	`model` text,
	`prompt_version` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cache_read_tokens` integer,
	`cache_write_tokens` integer,
	`cost_usd` real,
	`latency_ms` integer,
	`status` text DEFAULT 'ok' NOT NULL,
	`detail` text,
	`raw` text,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `spans_trace_at_idx` ON `spans` (`trace_id`,`at`);--> statement-breakpoint
CREATE TABLE `test_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`set_name` text NOT NULL,
	`case_id` text NOT NULL,
	`language` text,
	`scenario` text,
	`messages` text NOT NULL,
	`expected_outcome` text,
	`persona` text,
	`notes` text,
	`uploaded_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `traces` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`external_id` text,
	`language` text,
	`outcome` text,
	`test_case_id` text,
	`eval_run_id` text,
	`started_at` text NOT NULL,
	`ended_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `traces_external_idx` ON `traces` (`external_id`);--> statement-breakpoint
CREATE INDEX `traces_started_idx` ON `traces` (`started_at`);