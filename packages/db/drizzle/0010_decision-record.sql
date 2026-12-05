-- The table now records only answers. A parked call lives in the checkpoint, so
-- rows for calls that were never answered carry nothing this table still owns;
-- a decided row is kept.
DELETE FROM "agent_approval" WHERE "status" NOT IN ('approved','rejected') OR "decided_by_user_id" IS NULL;--> statement-breakpoint
DROP INDEX "agent_approval_run_call_idx";--> statement-breakpoint
DROP INDEX "agent_approval_conversation_status_idx";--> statement-breakpoint
ALTER TABLE "agent_approval" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "agent_approval" ALTER COLUMN "decided_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_approval" ALTER COLUMN "decided_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "agent_approval" ALTER COLUMN "decided_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_approval" DROP CONSTRAINT "agent_approval_pkey";--> statement-breakpoint
ALTER TABLE "agent_approval" ADD CONSTRAINT "agent_approval_run_id_tool_call_id_pk" PRIMARY KEY("run_id","tool_call_id");--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "conversation_id";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "approval";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "input";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "card";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "requested_by_user_id";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "created_at";--> statement-breakpoint
ALTER TABLE "agent_approval" DROP COLUMN "expires_at";
