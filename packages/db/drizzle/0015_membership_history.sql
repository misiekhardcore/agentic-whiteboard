ALTER TABLE "organization" ADD COLUMN "personal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "organization_personal_idx" ON "organization" USING btree ("personal");--> statement-breakpoint
CREATE OR REPLACE FUNCTION grant_default_plan() RETURNS trigger AS $$
BEGIN
	IF TG_TABLE_NAME = 'organization' THEN
		IF NEW.personal THEN
			RETURN NEW;
		END IF;
	END IF;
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
INSERT INTO organization (id, name, slug, personal)
SELECT u.id, u.name, u.id, true FROM "user" u
ON CONFLICT (id) DO NOTHING;--> statement-breakpoint
INSERT INTO member (id, organization_id, user_id, role)
SELECT 'member_personal_' || o.id, o.id, o.id, 'owner' FROM organization o
WHERE o.personal = true
ON CONFLICT (organization_id, user_id) DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION create_personal_organization() RETURNS trigger AS $$
BEGIN
	INSERT INTO organization (id, name, slug, personal)
	VALUES (NEW.id, NEW.name, NEW.id, true)
	ON CONFLICT (id) DO NOTHING;
	INSERT INTO member (id, organization_id, user_id, role)
	VALUES ('member_personal_' || NEW.id, NEW.id, NEW.id, 'owner')
	ON CONFLICT (organization_id, user_id) DO NOTHING;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER user_create_personal_organization AFTER INSERT ON "user" FOR EACH ROW EXECUTE FUNCTION create_personal_organization();--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "member_live_org_idx" ON "member" USING btree ("organization_id") WHERE "member"."revoked_at" is null;--> statement-breakpoint
ALTER TABLE "credit_usage" ADD COLUMN "member_id" text;--> statement-breakpoint
ALTER TABLE "credit_reservation" ADD COLUMN "member_id" text;--> statement-breakpoint
UPDATE "credit_usage" c SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = c."owner_id" AND m."user_id" = c."user_id";--> statement-breakpoint
UPDATE "credit_reservation" r SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = r."owner_id" AND m."user_id" = r."user_id";--> statement-breakpoint
INSERT INTO "member" ("id", "organization_id", "user_id", "role", "revoked_at")
SELECT 'member_revoked_' || c."owner_id" || '_' || c."user_id", c."owner_id", c."user_id", 'member', now()
FROM (
	SELECT DISTINCT "owner_id", "user_id" FROM "credit_usage" WHERE "member_id" IS NULL
	UNION
	SELECT DISTINCT "owner_id", "user_id" FROM "credit_reservation" WHERE "member_id" IS NULL
) c
JOIN "organization" o ON o."id" = c."owner_id"
ON CONFLICT ("organization_id", "user_id") DO NOTHING;--> statement-breakpoint
UPDATE "credit_usage" c SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = c."owner_id" AND m."user_id" = c."user_id" AND c."member_id" IS NULL;--> statement-breakpoint
UPDATE "credit_reservation" r SET "member_id" = m."id" FROM "member" m WHERE m."organization_id" = r."owner_id" AND m."user_id" = r."user_id" AND r."member_id" IS NULL;--> statement-breakpoint
ALTER TABLE "credit_usage" ALTER COLUMN "member_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_reservation" ALTER COLUMN "member_id" SET NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS "credit_usage_owner_user_period_idx";--> statement-breakpoint
ALTER TABLE "credit_usage" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "credit_usage" DROP COLUMN "owner_type";--> statement-breakpoint
ALTER TABLE "credit_usage" DROP COLUMN "owner_id";--> statement-breakpoint
CREATE UNIQUE INDEX "credit_usage_member_period_idx" ON "credit_usage" USING btree ("member_id", "period_start");--> statement-breakpoint
ALTER TABLE "credit_usage" ADD CONSTRAINT "credit_usage_member_fk" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
DROP INDEX IF EXISTS "credit_reservation_user_idx";--> statement-breakpoint
ALTER TABLE "credit_reservation" DROP COLUMN "user_id";--> statement-breakpoint
CREATE INDEX "credit_reservation_member_idx" ON "credit_reservation" USING btree ("member_id");--> statement-breakpoint
ALTER TABLE "credit_reservation" ADD CONSTRAINT "credit_reservation_member_fk" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE restrict ON UPDATE no action;
