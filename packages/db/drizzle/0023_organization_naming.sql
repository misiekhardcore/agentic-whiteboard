ALTER TABLE "model_config" RENAME COLUMN "org_id" TO "organization_id";--> statement-breakpoint
ALTER TABLE "model_config" RENAME CONSTRAINT "model_config_org_id_organization_id_fk" TO "model_config_organization_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "agent_run" RENAME COLUMN "model_config_org_id" TO "model_config_organization_id";--> statement-breakpoint
ALTER TABLE "agent_run" RENAME CONSTRAINT "agent_run_model_config_org_id_model_config_org_id_fk" TO "agent_run_model_config_organization_id_model_config_organization_id_fk";--> statement-breakpoint
ALTER TABLE "agent_run" DROP COLUMN "account_id";--> statement-breakpoint
ALTER TABLE "workspace" RENAME COLUMN "account_id" TO "organization_id";--> statement-breakpoint
ALTER INDEX "workspace_account_id_idx" RENAME TO "workspace_organization_id_idx";--> statement-breakpoint
ALTER TABLE "workspace_activity" RENAME COLUMN "account_id" TO "organization_id";--> statement-breakpoint
ALTER INDEX "workspace_activity_account_created_idx" RENAME TO "workspace_activity_organization_created_idx";--> statement-breakpoint
ALTER TABLE "media" RENAME COLUMN "account_id" TO "organization_id";--> statement-breakpoint
ALTER INDEX "media_account_id_idx" RENAME TO "media_organization_id_idx";--> statement-breakpoint
ALTER INDEX "member_live_org_idx" RENAME TO "member_live_organization_idx";--> statement-breakpoint
ALTER INDEX "member_org_user_idx" RENAME TO "member_organization_user_idx";--> statement-breakpoint
ALTER INDEX "invitation_org_id_idx" RENAME TO "invitation_organization_id_idx";--> statement-breakpoint
ALTER INDEX "invitation_pending_org_email_idx" RENAME TO "invitation_pending_organization_email_idx";
