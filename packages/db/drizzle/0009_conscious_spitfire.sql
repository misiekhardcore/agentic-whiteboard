CREATE TABLE "agent_approval" (
	"run_id" text NOT NULL,
	"tool_call_id" text NOT NULL,
	"capability" text NOT NULL,
	"status" text NOT NULL,
	"decided_by_user_id" text NOT NULL,
	"note" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_approval_run_id_tool_call_id_pk" PRIMARY KEY("run_id","tool_call_id")
);
--> statement-breakpoint
ALTER TABLE "agent_approval" ADD CONSTRAINT "agent_approval_run_id_agent_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_run"("id") ON DELETE cascade ON UPDATE no action;