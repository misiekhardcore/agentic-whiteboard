CREATE TABLE "model_config" (
	"account_id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"base_url" text,
	"model_name" text NOT NULL,
	"key_ciphertext" text NOT NULL,
	"key_mask" text NOT NULL,
	"updated_by_user_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_failure_reason" text,
	"last_failed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "model_source" text;--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "model_provider" text;--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "model_name" text;
