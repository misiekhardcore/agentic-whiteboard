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
	"last_failed_at" timestamp with time zone,
	CONSTRAINT "model_config_account_id_organization_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "model_config_account_id" text;--> statement-breakpoint
ALTER TABLE "agent_run" ADD CONSTRAINT "agent_run_model_config_account_id_model_config_account_id_fk" FOREIGN KEY ("model_config_account_id") REFERENCES "public"."model_config"("account_id") ON DELETE set null ON UPDATE no action;
