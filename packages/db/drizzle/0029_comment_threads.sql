CREATE TABLE "comment_thread" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"surface" text NOT NULL,
	"block_id" text,
	"anchor_start" text,
	"anchor_end" text,
	"shape_id" text,
	"anchor_x" double precision,
	"anchor_y" double precision,
	"anchor_quote" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "comment_thread_organization_id_idx" ON "comment_thread" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "comment_thread_workspace_id_idx" ON "comment_thread" USING btree ("workspace_id");
--> statement-breakpoint
CREATE TABLE "comment" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"author_user_id" text NOT NULL,
	"body" text NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "comment_thread"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "comment_thread_id_idx" ON "comment" USING btree ("thread_id");