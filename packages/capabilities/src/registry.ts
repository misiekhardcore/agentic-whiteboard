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
import {
  addChatQueueItem,
  editChatQueueItem,
  listChatQueue,
  pauseChatQueue,
  removeChatQueueItem,
  reorderChatQueue,
  resumeChatQueue,
  sendChatQueueItemNow,
} from "./capabilities/chat-queue";
import {
  archiveChatThread,
  branchChatThread,
  createChatThread,
  deleteChatThread,
  listChatThreads,
  readChatThread,
  renameChatThread,
  restoreChatThread,
} from "./capabilities/chat-thread";
import {
  commentDelete,
  commentEdit,
  commentList,
  commentReply,
  commentThreadCreate,
  commentThreadDelete,
  commentThreadList,
  commentThreadResolve,
} from "./capabilities/comment-thread";
import { createWorkspace } from "./capabilities/create-workspace";
import { docAppend } from "./capabilities/doc-append";
import { docConnection } from "./capabilities/doc-connection";
import { docRead } from "./capabilities/doc-read";
import { docReplace } from "./capabilities/doc-replace";
import { docSave } from "./capabilities/doc-save";
import { exportCanvas } from "./capabilities/export-canvas";
import { exportDocument } from "./capabilities/export-document";
import { helpSearch } from "./capabilities/help-search";
import { listActivity } from "./capabilities/list-activity";
import { listWorkspaces } from "./capabilities/list-workspaces";
import { mediaCreate } from "./capabilities/media-create";
import { mediaDelete } from "./capabilities/media-delete";
import { mediaRead } from "./capabilities/media-read";
import { memberChangeRole } from "./capabilities/member-change-role";
import { memberInvite } from "./capabilities/member-invite";
import { memberRemove } from "./capabilities/member-remove";
import { moveWorkspace } from "./capabilities/move-workspace";
import { organizationCreate } from "./capabilities/organization-create";
import { organizationList } from "./capabilities/organization-list";
import { organizationRead } from "./capabilities/organization-read";
import { organizationUpdate } from "./capabilities/organization-update";
import { passwordChange } from "./capabilities/password-change";
import { preferencesUpdate } from "./capabilities/preferences-update";
import { profileRead } from "./capabilities/profile-read";
import { profileUpdate } from "./capabilities/profile-update";
import { readWorkspace } from "./capabilities/read-workspace";
import { runBudgetRead } from "./capabilities/run-budget";
import { runReserve } from "./capabilities/run-reserve";
import { runSettle } from "./capabilities/run-settle";
import { organizationSecretRead, organizationSecretWrite } from "./capabilities/secret";
import { sessionRevokeAll } from "./capabilities/session-revoke-all";
import { updateWorkspace } from "./capabilities/update-workspace";
import { archiveWorkspace } from "./capabilities/workspace-archive";
import { deleteWorkspace } from "./capabilities/workspace-delete";
import { restoreWorkspace } from "./capabilities/workspace-restore";
import { workspaceShareCreate } from "./capabilities/workspace-share-create";
import { workspaceShareRevoke } from "./capabilities/workspace-share-revoke";

export const capabilities = [
  billingRead,
  billingCheckout,
  billingPortal,
  runBudgetRead,
  runReserve,
  runSettle,
  listActivity,
  listWorkspaces,
  readWorkspace,
  createWorkspace,
  commentThreadCreate,
  commentThreadDelete,
  commentThreadList,
  commentThreadResolve,
  commentList,
  commentDelete,
  commentEdit,
  commentReply,
  updateWorkspace,
  moveWorkspace,
  docConnection,
  docRead,
  docAppend,
  docReplace,
  docSave,
  exportDocument,
  exportCanvas,
  helpSearch,
  mediaRead,
  mediaCreate,
  mediaDelete,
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
  deleteWorkspace,
  workspaceShareCreate,
  workspaceShareRevoke,
  organizationRead,
  organizationCreate,
  organizationUpdate,
  organizationSecretRead,
  organizationSecretWrite,
  profileRead,
  profileUpdate,
  preferencesUpdate,
  passwordChange,
  sessionRevokeAll,
  organizationList,
  memberInvite,
  memberRemove,
  memberChangeRole,
  createChatThread,
  branchChatThread,
  listChatThreads,
  readChatThread,
  renameChatThread,
  archiveChatThread,
  restoreChatThread,
  deleteChatThread,
  listChatQueue,
  addChatQueueItem,
  editChatQueueItem,
  removeChatQueueItem,
  reorderChatQueue,
  sendChatQueueItemNow,
  resumeChatQueue,
  pauseChatQueue,
] as const;

export const approvalGatedCapabilities = capabilities.filter(
  (capability) => capability.approval !== undefined,
);
