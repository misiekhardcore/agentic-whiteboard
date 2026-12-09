ALTER TABLE "workspace_activity" DROP CONSTRAINT "workspace_activity_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_activity" ALTER COLUMN "workspace_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "sequence" bigserial NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "account_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "surface" text DEFAULT 'WORKSPACE' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "actor_type" text DEFAULT 'PERSON' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "requested_by_user_id" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "approved_by_user_id" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "outcome" text DEFAULT 'SUCCEEDED' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "proposal_id" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "target_surface_id" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "summary" jsonb;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "details" jsonb;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "reverts" text;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD COLUMN "transaction_id" text;--> statement-breakpoint
UPDATE "workspace_activity" SET "account_id" = "workspace"."account_id" FROM "workspace" WHERE "workspace"."id" = "workspace_activity"."workspace_id" AND "workspace_activity"."account_id" = '';--> statement-breakpoint
ALTER TABLE "workspace_activity" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD CONSTRAINT "workspace_activity_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_activity" ADD CONSTRAINT "workspace_activity_approved_by_user_id_user_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_activity_account_created_idx" ON "workspace_activity" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "workspace_activity_transaction_idx" ON "workspace_activity" USING btree ("transaction_id");