ALTER TABLE "workspace" ADD COLUMN "position" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "canvas_room_id" text;--> statement-breakpoint
UPDATE "workspace" SET "canvas_room_id" = "id";--> statement-breakpoint
UPDATE "workspace" SET "position" = "ranked"."position" FROM (
	SELECT "id", (row_number() OVER (PARTITION BY "account_id", "status" ORDER BY "created_at", "id") - 1) * 10 AS "position"
	FROM "workspace"
) AS "ranked"
WHERE "workspace"."id" = "ranked"."id";
