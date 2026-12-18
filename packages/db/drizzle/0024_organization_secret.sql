CREATE TABLE "organization_secret" (
	"organization_id" text NOT NULL,
	"use_case" text NOT NULL,
	"provider" text NOT NULL,
	"base_url" text,
	"model_name" text NOT NULL,
	"key_ciphertext" text NOT NULL,
	"key_mask" text NOT NULL,
	"updated_by_user_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_failure_reason" text,
	"last_failed_at" timestamp with time zone,
	CONSTRAINT "organization_secret_organization_id_use_case_pk" PRIMARY KEY("organization_id","use_case"),
	CONSTRAINT "organization_secret_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
INSERT INTO "organization_secret" ("organization_id", "use_case", "provider", "base_url", "model_name", "key_ciphertext", "key_mask", "updated_by_user_id", "updated_at", "last_failure_reason", "last_failed_at")
SELECT "organization_id", 'chat', "provider", "base_url", "model_name", "key_ciphertext", "key_mask", "updated_by_user_id", "updated_at", "last_failure_reason", "last_failed_at" FROM "model_config";
--> statement-breakpoint
ALTER TABLE "agent_run" DROP CONSTRAINT "agent_run_model_config_organization_id_model_config_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_run" DROP COLUMN "model_config_organization_id";
--> statement-breakpoint
DROP TABLE "model_config";
