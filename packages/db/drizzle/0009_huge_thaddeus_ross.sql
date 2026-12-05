CREATE TABLE "agent_approval" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"tool_call_id" text NOT NULL,
	"capability" text NOT NULL,
	"approval" text NOT NULL,
	"input" jsonb NOT NULL,
	"card" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"decided_by_user_id" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agent_approval" ADD CONSTRAINT "agent_approval_run_id_agent_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_approval_run_call_idx" ON "agent_approval" USING btree ("run_id","tool_call_id");--> statement-breakpoint
CREATE INDEX "agent_approval_conversation_status_idx" ON "agent_approval" USING btree ("conversation_id","status");