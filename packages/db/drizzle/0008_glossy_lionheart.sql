CREATE TABLE "agent_checkpoint" (
	"conversation_id" text NOT NULL,
	"checkpoint_id" text NOT NULL,
	"parent_id" text,
	"step" integer NOT NULL,
	"state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_checkpoint_conversation_id_checkpoint_id_pk" PRIMARY KEY("conversation_id","checkpoint_id")
);
--> statement-breakpoint
CREATE TABLE "agent_run" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"message_id" text NOT NULL,
	"workspace_id" text,
	"account_id" text NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"abort_reason" text,
	"lease_holder" text,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_run" ADD CONSTRAINT "agent_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_checkpoint_conversation_step_idx" ON "agent_checkpoint" USING btree ("conversation_id","step");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_run_conversation_message_idx" ON "agent_run" USING btree ("conversation_id","message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_run_running_conversation_idx" ON "agent_run" USING btree ("conversation_id") WHERE status = 'running';--> statement-breakpoint
CREATE INDEX "agent_run_conversation_created_idx" ON "agent_run" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_run_lease_expires_at_idx" ON "agent_run" USING btree ("lease_expires_at");