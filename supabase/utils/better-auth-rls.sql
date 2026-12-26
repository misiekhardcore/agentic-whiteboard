-- Better Auth keeps its tables in `public` and the app reaches them with the
-- `postgres` role through Drizzle. `public` is also the schema PostgREST serves,
-- so the same tables are reachable by the `anon` / `authenticated` roles that
-- the gateway binds the publishable key to.
--
-- Better Auth defines no policies for those roles, so enabling RLS without any
-- policy makes every row invisible over `/rest/v1/`. `postgres` and
-- `service_role` both carry BYPASSRLS, so the app and the server-side secret
-- key keep working unchanged.
--
-- Every table in v2's schema is listed, including `jwks`: its `private_key`
-- column is the identity signing key, so a browser reaching it through the
-- gateway would be a credential leak. Tables Drizzle adds later inherit the
-- `postgres` default privileges at the bottom.
--
-- Apply after the app's migrations have created the tables. `pnpm db:policies`
-- runs this file against the running stack:
--
--   docker compose -f supabase/docker-compose.yml exec -T db \
--     psql -U postgres -d agentic_whiteboard_v2 < utils/better-auth-rls.sql

ALTER TABLE public."user"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitation     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jwks           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_room       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_room_lease ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_room_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_room_lease ENABLE ROW LEVEL SECURITY;

-- Belt and braces: no policy exists for these roles, and no grant should either.
REVOKE ALL ON
  public."user",
  public.account,
  public.session,
  public.verification,
  public.organization,
  public.member,
  public.invitation,
  public.jwks,
  public.workspace,
  public.doc_room,
  public.doc_room_lease,
  public.canvas_room_state,
  public.canvas_room_lease
FROM anon, authenticated;

-- The server-side secret key (`service_role`) is meant to be the admin key, as
-- on hosted Supabase. Tables Drizzle creates later inherit these privileges.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;
