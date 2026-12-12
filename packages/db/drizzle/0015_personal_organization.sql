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
CREATE TRIGGER user_create_personal_organization AFTER INSERT ON "user" FOR EACH ROW EXECUTE FUNCTION create_personal_organization();
