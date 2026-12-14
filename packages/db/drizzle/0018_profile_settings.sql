ALTER TABLE "user" ADD COLUMN "theme" text DEFAULT 'system' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "time_zone" text DEFAULT 'UTC' NOT NULL;
