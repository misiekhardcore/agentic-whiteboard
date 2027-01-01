CREATE TABLE "change_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"surface" text NOT NULL,
	"transaction_id" text NOT NULL,
	"topic" text NOT NULL,
	"keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "change_outbox_surface_transaction_idx" ON "change_outbox" USING btree ("surface","transaction_id");--> statement-breakpoint
CREATE INDEX "change_outbox_pending_idx" ON "change_outbox" USING btree ("created_at") WHERE "delivered_at" is null;
