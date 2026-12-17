ALTER TABLE "agent_run" ADD COLUMN "member_id" text;--> statement-breakpoint
ALTER TABLE "chat_thread" ADD COLUMN "member_id" text;--> statement-breakpoint
INSERT INTO "member" ("id", "organization_id", "user_id", "role", "revoked_at")
SELECT 'member_revoked_' || t."account_id" || '_' || t."user_id", t."account_id", t."user_id", 'member', now()
FROM (
  SELECT DISTINCT "account_id", "user_id" FROM "chat_thread"
  UNION
  SELECT DISTINCT "account_id", "requested_by_user_id" FROM "agent_run"
) t
JOIN "organization" o ON o."id" = t."account_id"
JOIN "user" u ON u."id" = t."user_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "chat_thread" t SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = t."account_id" AND m."user_id" = t."user_id";--> statement-breakpoint
UPDATE "agent_run" r SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = r."account_id" AND m."user_id" = r."requested_by_user_id";--> statement-breakpoint
DELETE FROM "agent_run" WHERE "member_id" IS NULL;--> statement-breakpoint
ALTER TABLE "chat_thread" ALTER COLUMN "member_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_run" ALTER COLUMN "member_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_thread" DROP CONSTRAINT "chat_thread_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "chat_thread_user_updated_idx";--> statement-breakpoint
ALTER TABLE "chat_thread" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "chat_thread" DROP COLUMN "account_id";--> statement-breakpoint
ALTER TABLE "agent_run" ADD CONSTRAINT "agent_run_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_thread" ADD CONSTRAINT "chat_thread_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_thread_member_updated_idx" ON "chat_thread" USING btree ("member_id","updated_at");
