CREATE TABLE "billing_event" (
	"event_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_invoice" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"hosted_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_subscription" (
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"provider" text DEFAULT 'stripe' NOT NULL,
	"provider_customer_id" text NOT NULL,
	"provider_subscription_id" text NOT NULL,
	"plan_id" text NOT NULL,
	"status" text NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"payment_failed_amount_cents" integer,
	"payment_failed_currency" text,
	"payment_failed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscription_owner_type_owner_id_pk" PRIMARY KEY("owner_type","owner_id"),
	CONSTRAINT "billing_subscription_provider_subscription_id_unique" UNIQUE("provider_subscription_id")
);
--> statement-breakpoint
CREATE TABLE "entitlement" (
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"plan_id" text NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"credits_used" integer DEFAULT 0 NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlement_owner_type_owner_id_pk" PRIMARY KEY("owner_type","owner_id")
);
--> statement-breakpoint
CREATE INDEX "billing_invoice_owner_idx" ON "billing_invoice" USING btree ("owner_type","owner_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION grant_default_plan() RETURNS trigger AS $$
BEGIN
	INSERT INTO entitlement (owner_type, owner_id, plan_id, seats, period_start, period_end)
	VALUES (
		CASE TG_TABLE_NAME WHEN 'user' THEN 'person' ELSE 'organization' END,
		NEW.id,
		'free',
		1,
		date_trunc('month', now() at time zone 'utc') at time zone 'utc',
		(date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc'
	)
	ON CONFLICT (owner_type, owner_id) DO NOTHING;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER user_grant_default_plan AFTER INSERT ON "user" FOR EACH ROW EXECUTE FUNCTION grant_default_plan();--> statement-breakpoint
CREATE TRIGGER organization_grant_default_plan AFTER INSERT ON organization FOR EACH ROW EXECUTE FUNCTION grant_default_plan();--> statement-breakpoint
INSERT INTO entitlement (owner_type, owner_id, plan_id, seats, period_start, period_end)
SELECT 'person', id, 'free', 1, date_trunc('month', now() at time zone 'utc') at time zone 'utc', (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc'
FROM "user"
ON CONFLICT (owner_type, owner_id) DO NOTHING;--> statement-breakpoint
INSERT INTO entitlement (owner_type, owner_id, plan_id, seats, period_start, period_end)
SELECT 'organization', id, 'free', 1, date_trunc('month', now() at time zone 'utc') at time zone 'utc', (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc'
FROM organization
ON CONFLICT (owner_type, owner_id) DO NOTHING;
