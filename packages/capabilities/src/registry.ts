import { billingCheckout } from "./capabilities/billing-checkout";
import { billingPortal } from "./capabilities/billing-portal";
import { billingRead } from "./capabilities/billing-read";
import { canvasAlign } from "./capabilities/canvas-align";
import { canvasCreate } from "./capabilities/canvas-create";
import { canvasDelete } from "./capabilities/canvas-delete";
import { canvasDistribute } from "./capabilities/canvas-distribute";
import { canvasLabel } from "./capabilities/canvas-label";
import { canvasMove } from "./capabilities/canvas-move";
import { canvasPlace } from "./capabilities/canvas-place";
import { canvasRead } from "./capabilities/canvas-read";
import { canvasStack } from "./capabilities/canvas-stack";
import { canvasUpdate } from "./capabilities/canvas-update";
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

/**
 * Every capability the app offers. The list is the single place that says what
 * exists; `callers` decides what the agent may reach.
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
  organizationRead,
  organizationCreate,
  memberInvite,
  memberRemove,
  memberChangeRole,
] as const;

/** What the agent may call, in registry order. */
export const agentCapabilities = capabilities.filter((capability) =>
  capability.callers.includes("agent"),
);
