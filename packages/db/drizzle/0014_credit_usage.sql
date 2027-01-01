ALTER TABLE "entitlement" DROP COLUMN "credits_used";--> statement-breakpoint
ALTER TABLE "entitlement" DROP COLUMN "credits_reserved";--> statement-breakpoint
ALTER TABLE "credit_reservation" ADD COLUMN "user_id" text;--> statement-breakpoint
UPDATE "credit_reservation" SET "user_id" = "agent_run"."requested_by_user_id" FROM "agent_run" WHERE "agent_run"."id" = "credit_reservation"."run_id";--> statement-breakpoint
DELETE FROM "credit_reservation" WHERE "user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "credit_reservation" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_reservation" ADD CONSTRAINT "credit_reservation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_reservation_user_idx" ON "credit_reservation" USING btree ("user_id");--> statement-breakpoint
CREATE TABLE "credit_usage" (
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"user_id" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "credit_usage_owner_user_period_idx" ON "credit_usage" USING btree ("owner_type","owner_id","user_id","period_start");--> statement-breakpoint
ALTER TABLE "credit_usage" ADD CONSTRAINT "credit_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
