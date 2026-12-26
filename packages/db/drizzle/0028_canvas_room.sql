CREATE TABLE "canvas_room_state" (
	"room_id" text PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"applied_json" text DEFAULT '{}' NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "canvas_room_lease" (
	"room_id" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "canvas_room_lease_expires_at_idx" ON "canvas_room_lease" USING btree ("expires_at");
