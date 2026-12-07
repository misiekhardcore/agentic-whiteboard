import { billingCheckout } from "./capabilities/billing-checkout";
import { billingPortal } from "./capabilities/billing-portal";
import { billingRead } from "./capabilities/billing-read";
import { canvasRead } from "./capabilities/canvas-read";
import {
  canvasAlign,
  canvasCreate,
  canvasDelete,
  canvasDistribute,
  canvasLabel,
  canvasMove,
  canvasPlace,
  canvasStack,
  canvasUpdate,
} from "./capabilities/canvas-write";
import { createWorkspace } from "./capabilities/create-workspace";
import { docAppend } from "./capabilities/doc-append";
import { docConnection } from "./capabilities/doc-connection";
import { docRead } from "./capabilities/doc-read";
import { docReplace } from "./capabilities/doc-replace";
import { docSave } from "./capabilities/doc-save";
import { listWorkspaces } from "./capabilities/list-workspaces";
import { memberChangeRole } from "./capabilities/member-change-role";
import { memberInvite } from "./capabilities/member-invite";
import { memberRemove } from "./capabilities/member-remove";
import { organizationCreate } from "./capabilities/organization-create";
import { organizationRead } from "./capabilities/organization-read";
import { readWorkspace } from "./capabilities/read-workspace";
import { archiveWorkspace } from "./capabilities/workspace-archive";
import { restoreWorkspace } from "./capabilities/workspace-restore";

/**
 * Every capability the app offers. The list is the single place that says what
 * exists, and every one of them is a tool: the treatment on the capability
 * decides whether the agent acts, answers with a steps card or names the
 * control and stops.
 */
export const capabilities = [
  billingRead,
  billingCheckout,
  billingPortal,
  listWorkspaces,
  readWorkspace,
  createWorkspace,
  docConnection,
  docRead,
  docAppend,
  docReplace,
  docSave,
  canvasRead,
  canvasCreate,
  canvasUpdate,
  canvasDelete,
  canvasLabel,
  canvasMove,
  canvasPlace,
  canvasAlign,
  canvasStack,
  canvasDistribute,
  archiveWorkspace,
  restoreWorkspace,
  organizationRead,
  organizationCreate,
  memberInvite,
  memberRemove,
  memberChangeRole,
] as const;

/**
 * The capabilities whose agent calls wait for a person, straight from the
 * registry. The agent service does not keep a second list: the declaration is
 * the only source of approval, and only a capability the agent may act through
 * can declare one.
 */
export const approvalGatedCapabilities = capabilities.filter(
  (capability) => capability.approval !== undefined,
);
