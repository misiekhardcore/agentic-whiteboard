import { randomBytes } from "node:crypto";

import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { upgradePath } from "../billing/credits";
import { can, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { workspacePlanFor } from "./workspace-plan";

function linkRefusal(planName: string, upgrade: string | null): ReturnType<typeof refusal> {
  const route =
    upgrade === null
      ? "Open Settings → Billing (/dashboard/billing) to change your plan."
      : `Upgrade to ${upgrade} in Settings → Billing (/dashboard/billing).`;

  return refusal("limit-reached", `Share links are not included in the ${planName} plan. ${route}`);
}

export const workspaceShareCreate = defineCapability<
  { workspaceId: string },
  {
    workspaceId: string;
    link: { token: string; createdBy: string | null; createdAt: string };
  },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "workspace_share_create",
  description:
    "Create the read-only public share link for a workspace on a plan that includes them.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace_share", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["workspace_share_create"]);
    }

    if (workspaceReadOnly(workspace)) {
      return refusal("read-only", "This workspace is archived and cannot mint a share link.");
    }

    const resolved = await workspacePlanFor(context, { memberId: context.actor.memberId });
    if (!resolved.plan.shareLinks) {
      const upgraded = upgradePath(resolved.plan, resolved.audience);
      return linkRefusal(resolved.plan.name, upgraded?.name ?? null);
    }

    const existing = await context.shares.find(workspace.id);
    if (existing !== null) {
      return success({
        workspaceId: workspace.id,
        link: {
          token: existing.token,
          createdBy: existing.createdBy,
          createdAt: existing.createdAt,
        },
      });
    }

    const token = randomBytes(32).toString("base64url");
    const created = await context.shares.create({
      workspaceId: workspace.id,
      token,
      createdByUserId: context.actor.userId,
    });

    return success({
      workspaceId: workspace.id,
      link: {
        token: created.token,
        createdBy: created.createdBy,
        createdAt: created.createdAt,
      },
    });
  },
  changes: (output) => [{ key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" }],
});
