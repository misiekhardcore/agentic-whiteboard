CREATE TABLE "llm_usage_event" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"member_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"run_id" text,
	"message_id" text,
	"use_case" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"model_source" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"error_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "llm_usage_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "llm_usage_event_organization_created_idx" ON "llm_usage_event" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE INDEX "llm_usage_event_organization_model_created_idx" ON "llm_usage_event" USING btree ("organization_id","provider","model","created_at");
