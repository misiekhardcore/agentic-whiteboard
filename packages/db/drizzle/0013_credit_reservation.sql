ALTER TABLE "entitlement" ADD COLUMN "credits_reserved" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE "credit_reservation" (
	"run_id" text PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"credits" integer NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_reservation_owner_fk" FOREIGN KEY ("owner_type","owner_id") REFERENCES "entitlement"("owner_type","owner_id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX "credit_reservation_owner_idx" ON "credit_reservation" USING btree ("owner_type","owner_id");
