import type {
  ActivityEntryRecord,
  Actor,
  AuditActorType,
  AuditRecorder,
  ChangeBatch,
  CanvasContent,
  ChatThreadContext,
  DocProjection,
  MediaStoragePort,
  ModelProvider,
  Outcome,
  Role,
  SecretUseCase,
  RoomOwnerPort,
  WorkspacePermission,
  WorkspaceStatus,
  WorkspaceSurface,
} from "@v2/contracts";

import type { BillingGateway } from "./billing/types";

export type AuditSubject = {
  actorType: AuditActorType;
  actorUserId: string | null;
  approvedByUserId: string | null;
  runId: string | null;
  proposalId: string | null;
  startedAt: number;
  input: unknown;
};

export type AuditRecorderPort = AuditRecorder;

export type WorkspaceRecord = {
  id: string;
  name: string;
  organizationId: string;
  docRoomId: string;
  canvasRoomId?: string;
  archived: boolean;
};

export type WorkspaceAccess = WorkspaceRecord & {
  permission: WorkspacePermission;
};

export type WorkspaceShareLinkRecord = {
  workspaceId: string;
  token: string;
  createdByUserId: string;
  createdBy: string | null;
  createdAt: string;
};

export type WorkspaceShareReader = {
  find(workspaceId: string): Promise<WorkspaceShareLinkRecord | null>;
  create(input: {
    workspaceId: string;
    token: string;
    createdByUserId: string;
  }): Promise<WorkspaceShareLinkRecord>;
  revoke(workspaceId: string): Promise<boolean>;
  resolve(token: string): Promise<WorkspaceRecord | null>;
};

export type WorkspaceSummaryRecord = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  position: number;
  surfaces: WorkspaceSurface[];
  lastActivityAt: string;
  touchedBy: string | null;
  creator: string | null;
  archivedAt: string | null;
};

export type NewWorkspaceRecord = {
  id: string;
  name: string;
  status: WorkspaceStatus;
};

export type WorkspaceUpdateRecord = {
  id: string;
  name?: string;
  description?: string | null;
  status?: WorkspaceStatus;
  actorUserId: string | null;
  audit?: AuditSubject;
};

export type MoveWorkspaceRecord = {
  id: string;
  organizationId: string;
  status: WorkspaceStatus;
  previousId: string | null;
  nextId: string | null;
  actorUserId: string | null;
  audit?: AuditSubject;
};

export type MovedWorkspaceRecord = {
  id: string;
  status: WorkspaceStatus;
  position: number;
};

export type UpdatedWorkspaceRecord = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
};

export type WorkspaceLimitReached = { state: "limit-reached"; count: number };

export type WorkspaceReader = {
  findById(id: string): Promise<WorkspaceRecord | null>;
  list(
    organizationId: string,
    options: { includeArchived: boolean },
  ): Promise<WorkspaceSummaryRecord[]>;
  countActive(organizationId: string): Promise<number>;
  createWithinLimit(input: {
    organizationId: string;
    name: string;
    description?: string | null;
    createdBy: string | null;
    limit: number | null;
    audit?: AuditSubject;
  }): Promise<{ state: "created"; workspace: NewWorkspaceRecord } | WorkspaceLimitReached>;
  restoreWithinLimit(input: {
    id: string;
    organizationId: string;
    actorUserId: string | null;
    limit: number | null;
    audit?: AuditSubject;
  }): Promise<{ state: "restored" } | WorkspaceLimitReached>;
  remove(input: {
    id: string;
    organizationId: string;
    actorUserId: string | null;
    audit?: AuditSubject;
  }): Promise<void>;
  setArchived(input: {
    id: string;
    archived: boolean;
    actorUserId: string | null;
    audit?: AuditSubject;
  }): Promise<void>;
  move(input: MoveWorkspaceRecord): Promise<MovedWorkspaceRecord>;
  update(input: WorkspaceUpdateRecord): Promise<UpdatedWorkspaceRecord>;
};

export type MembershipRecord = {
  personal: boolean;
  memberId: string;
  organizationId: string;
  userId: string;
  role: Role;
};

export type MemberRecord = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: Role;
  name: string;
  email: string;
};

export type OrganizationSummary = {
  organization: { id: string; name: string; memberCount: number };
  member: { role: Role };
};

export type PendingInvitation = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
};

export type OrganizationFacts = {
  emailVerified: boolean;
  ownedOrganizations: number;
};

export type OrganizationView = {
  organization: { id: string; name: string; slug: string; logo: string | null; personal: boolean };
  role: Role;
  facts: OrganizationFacts;
  owned: OrganizationSummary[];
  memberOf: OrganizationSummary[];
  members: MemberRecord[];
  invitations: PendingInvitation[];
};

export type OrganizationSecretRecord = {
  organizationId: string;
  useCase: SecretUseCase;
  provider: ModelProvider;
  baseUrl: string | null;
  modelName: string;
  keyCiphertext: string;
  keyMask: string;
  updatedByUserId: string;
  updatedAt: Date;
  lastFailureReason: string | null;
  lastFailedAt: Date | null;
};

export type Theme = "light" | "dark" | "system";

export type Preferences = {
  theme: Theme;
  timeZone: string;
  readAloud: boolean;
  readAloudVoice: string;
};

export type PersonProfile = {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  preferences: Preferences;
  hasPassword: boolean;
};

export type OrganizationChoice = {
  organization: { id: string; name: string; personal: boolean };
  member: { role: Role | null };
};

export type PersonGateway = {
  profile(userId: string): Promise<PersonProfile | null>;
  updateProfile(input: { userId: string; name?: string; image?: string | null }): Promise<void>;
  updatePreferences(input: { userId: string; preferences: Partial<Preferences> }): Promise<void>;
  changePassword(input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<"changed" | "wrong-password" | "no-password">;
  revokeSessions(userId: string): Promise<void>;
  organizations(userId: string): Promise<OrganizationChoice[]>;
};

export type OrganizationGateway = {
  facts(userId: string): Promise<OrganizationFacts | null>;
  view(input: { userId: string; organizationId: string }): Promise<OrganizationView | null>;
  membership(input: { organizationId: string; userId: string }): Promise<MembershipRecord | null>;
  member(input: { organizationId: string; memberId: string }): Promise<MemberRecord | null>;
  create(input: { userId: string; name: string; slug: string }): Promise<void>;
  invite(input: { organizationId: string; email: string; role: Role }): Promise<void>;
  remove(input: { organizationId: string; memberId: string }): Promise<void>;
  changeRole(input: { organizationId: string; memberId: string; role: Role }): Promise<void>;
  rename(input: { organizationId: string; name: string }): Promise<void>;
  setLogo(input: { organizationId: string; logo: string | null }): Promise<void>;
  secrets(organizationId: string): Promise<OrganizationSecretRecord[]>;
  saveSecret(record: OrganizationSecretRecord): Promise<void>;
};

export type ChangesPublisher = (batches: readonly ChangeBatch[]) => void;

export type ChatThreadRecord = {
  id: string;
  memberId: string;
  workspaceId: string | null;
  workspaceName: string | null;
  title: string;
  branchedFromId: string | null;
  branchedFromMessageId: string | null;
  archivedAt: string | null;
  deletedAt: string | null;
  updatedAt: string;
};

export type ChatThreadSummaryRecord = {
  id: string;
  title: string;
  context: ChatThreadContext | null;
  lastActivityAt: string;
  archivedAt: string | null;
  branchedFrom: { threadId: string; messageId: string } | null;
};

export type ChatThreadPageRecord = {
  threads: ChatThreadSummaryRecord[];
  nextCursor: string | null;
  total: number;
};

export type ChatQueueItemRecord = {
  id: string;
  threadId: string;
  text: string;
  position: number;
  createdAt: string;
};

export type ChatQueueRecord = {
  paused: boolean;
  items: ChatQueueItemRecord[];
};

export type ChatQueueStore = {
  read(threadId: string): Promise<ChatQueueRecord | null>;
  add(input: {
    threadId: string;
    text: string;
    limit: number;
  }): Promise<
    | { state: "added"; item: ChatQueueItemRecord }
    | { state: "limit-reached" }
    | { state: "missing" }
  >;
  edit(input: {
    threadId: string;
    itemId: string;
    text: string;
  }): Promise<ChatQueueItemRecord | null>;
  remove(input: { threadId: string; itemId: string }): Promise<boolean>;
  reorder(input: {
    threadId: string;
    ids: readonly string[];
  }): Promise<ChatQueueItemRecord[] | null>;
  sendNow(input: { threadId: string; itemId: string }): Promise<ChatQueueItemRecord | null>;
  setPaused(input: { threadId: string; paused: boolean }): Promise<boolean>;
  clear(threadId: string): Promise<void>;
};

export type ChatThreadReader = {
  findById(id: string): Promise<ChatThreadRecord | null>;
  list(input: {
    memberId: string;
    includeArchived: boolean;
    limit: number;
    cursor?: string;
  }): Promise<ChatThreadPageRecord>;
  create(input: {
    id?: string;
    memberId: string;
    workspaceId: string | null;
    title?: string;
    branchedFromId?: string | null;
    branchedFromMessageId?: string | null;
  }): Promise<ChatThreadRecord>;
  fork(input: {
    newThreadId: string;
    threadId: string;
    messageId: string;
  }): Promise<Outcome<{ title: string }, { reason: "missing" | "unfinished" }>>;
  rename(input: { id: string; title: string }): Promise<ChatThreadRecord>;
  setArchived(input: {
    id: string;
    archived: boolean;
    deletedAt: string | null;
  }): Promise<ChatThreadRecord>;
  remove(id: string): Promise<void>;
};

export type MediaRow = {
  id: string;
  uploadedByUserId: string;
  organizationId: string;
  contentType: string;
  byteSize: number;
  storageKey: string;
};

export type MediaRowStore = {
  findById(id: string): Promise<MediaRow | null>;
  insert(row: MediaRow): Promise<void>;
  remove(id: string): Promise<void>;
};

export type HelpPassageRecord = {
  id: string;
  title: string;
  content: string;
  url: string;
  score: number;
};

export type HelpSearchPort = {
  search(input: { query: string; limit: number; floor: number }): Promise<HelpPassageRecord[]>;
};

export type { ActivityEntryRecord } from "@v2/contracts";

export type ActivityReaderPort = {
  list(input: { organizationId: string; [key: string]: unknown }): Promise<{
    entries: ActivityEntryRecord[];
    nextCursor: string | null;
    total: number;
  }>;
};

export type CommentThreadRecord = {
  id: string;
  organizationId: string;
  workspaceId: string;
  surface: string;
  blockId: string | null;
  anchorStart: string | null;
  anchorEnd: string | null;
  shapeId: string | null;
  anchorX: number | null;
  anchorY: number | null;
  anchorQuote: string;
  resolvedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

export type CommentRecord = {
  id: string;
  threadId: string;
  authorUserId: string;
  body: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommentThreadWithComments = CommentThreadRecord & { comments: CommentRecord[] };

export type CommentThreadStore = {
  createThread(input: {
    organizationId: string;
    workspaceId: string;
    surface: string;
    blockId?: string | null;
    anchorStart?: string | null;
    anchorEnd?: string | null;
    shapeId?: string | null;
    anchorX?: number | null;
    anchorY?: number | null;
    anchorQuote: string;
    createdByUserId: string;
  }): Promise<CommentThreadRecord>;
  findThread(id: string): Promise<CommentThreadRecord | null>;
  listWithComments(workspaceId: string, surface?: string): Promise<CommentThreadWithComments[]>;
  setResolved(id: string, resolved: boolean): Promise<CommentThreadRecord | null>;
  deleteThread(id: string): Promise<void>;
  addComment(input: {
    threadId: string;
    authorUserId: string;
    body: string;
  }): Promise<CommentRecord>;
  listComments(threadId: string): Promise<CommentRecord[]>;
  findComment(id: string): Promise<CommentRecord | null>;
  editComment(id: string, body: string): Promise<CommentRecord | null>;
  deleteComment(id: string): Promise<void>;
};

export type PdfImage = {
  bytes: ArrayBuffer;
  contentType: string;
};

export type PdfDocumentInput = {
  title: string;
  archived: boolean;
  document: DocProjection;
  loadImage: (mediaId: string) => Promise<PdfImage | null>;
};

export type PdfCanvasInput = {
  title: string;
  archived: boolean;
  canvas: CanvasContent;
  loadImage: (mediaId: string) => Promise<PdfImage | null>;
};

export type PdfExporterPort = {
  document(input: PdfDocumentInput): Promise<ReadableStream<Uint8Array>>;
  canvas(input: PdfCanvasInput): Promise<ReadableStream<Uint8Array>>;
};

export type CapabilityContext = {
  actor: Actor;
  workspaces?: WorkspaceReader;
  rooms?: RoomOwnerPort;
  organizations?: OrganizationGateway;
  people?: PersonGateway;
  billing?: BillingGateway;
  threads?: ChatThreadReader;
  queues?: ChatQueueStore;
  media?: MediaStoragePort;
  mediaRows?: MediaRowStore;
  shares?: WorkspaceShareReader;
  pdf?: PdfExporterPort;
  help?: HelpSearchPort;
  commentThreads?: CommentThreadStore;
  audit?: AuditRecorderPort;
  activity?: ActivityReaderPort;
  approvedByUserId?: string | null;
  proposalId?: string | null;
  publishChanges?: ChangesPublisher;
};
