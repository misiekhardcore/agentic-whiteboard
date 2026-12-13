CREATE TABLE "rate_limit_attempt" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_limit_attempt_window_idx" ON "rate_limit_attempt" USING btree ("action","key","at");--> statement-breakpoint
CREATE INDEX "rate_limit_attempt_at_idx" ON "rate_limit_attempt" USING btree ("at");
