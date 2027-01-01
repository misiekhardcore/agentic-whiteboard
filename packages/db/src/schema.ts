import type {
  AuditSummary,
  JsonValue,
  LlmUsageStatus,
  ModelProvider,
  ModelSource,
  SecretUseCase,
} from "@v2/contracts";
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; notNull: false; default: false }>({
  dataType() {
    return "bytea";
  },
});

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default("system"),
  timeZone: text("time_zone").notNull().default("UTC"),
  readAloud: boolean("read_aloud").notNull().default(false),
  readAloudVoice: text("read_aloud_voice").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const organization = pgTable(
  "organization",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    personal: boolean("personal").notNull().default(false),
    logo: text("logo"),
    metadata: text("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("organization_personal_idx").on(table.personal)],
);

export const member = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("member_user_id_idx").on(table.userId),
    index("member_live_organization_idx")
      .on(table.organizationId)
      .where(sql`${table.revokedAt} is null`),
    uniqueIndex("member_organization_user_idx").on(table.organizationId, table.userId),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("invitation_organization_id_idx").on(table.organizationId),
    uniqueIndex("invitation_pending_organization_email_idx")
      .on(table.organizationId, sql`lower(${table.email})`)
      .where(sql`status = 'pending'`),
  ],
);

export const workspace = pgTable(
  "workspace",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("PLANNING"),
    position: doublePrecision("position").notNull().default(0),
    docRoomId: text("doc_room_id").notNull(),
    canvasRoomId: text("canvas_room_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("workspace_organization_id_idx").on(table.organizationId)],
);

export const workspaceActivity = pgTable(
  "workspace_activity",
  {
    id: text("id").primaryKey(),
    sequence: bigserial("sequence", { mode: "number" }).notNull(),
    workspaceId: text("workspace_id"),
    organizationId: text("organization_id").notNull(),
    surface: text("surface").notNull().default("WORKSPACE"),
    kind: text("kind").notNull(),
    actorType: text("actor_type").notNull().default("PERSON"),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    approvedByUserId: text("approved_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    outcome: text("outcome").notNull().default("SUCCEEDED"),
    durationMs: integer("duration_ms"),
    runId: text("run_id"),
    proposalId: text("proposal_id"),
    inputHash: text("input_hash"),
    targetSurfaceId: text("target_surface_id"),
    summary: jsonb("summary").$type<AuditSummary>(),
    details: jsonb("details").$type<Record<string, JsonValue>>(),
    reverts: text("reverts"),
    transactionId: text("transaction_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("workspace_activity_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("workspace_activity_organization_created_idx").on(table.organizationId, table.createdAt),
    index("workspace_activity_transaction_idx").on(table.transactionId),
  ],
);

export const workspaceShareLink = pgTable("workspace_share_link", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdByUserId: text("created_by_user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const media = pgTable(
  "media",
  {
    id: text("id").primaryKey(),
    uploadedByUserId: text("uploaded_by_user_id").notNull(),
    organizationId: text("organization_id").notNull(),
    contentType: text("content_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("media_organization_id_idx").on(table.organizationId)],
);

export type MediaRow = typeof media.$inferSelect;

export const chatThread = pgTable(
  "chat_thread",
  {
    id: text("id").primaryKey(),
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id"),
    title: text("title").notNull(),
    branchedFromId: text("branched_from_id"),
    branchedFromMessageId: text("branched_from_message_id"),
    queuePaused: boolean("queue_paused").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("chat_thread_member_updated_idx").on(table.memberId, table.updatedAt),
    index("chat_thread_deleted_at_idx").on(table.deletedAt),
  ],
);

export type ChatThreadRow = typeof chatThread.$inferSelect;

export const chatQueueItem = pgTable(
  "chat_queue_item",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => chatThread.id, { onDelete: "cascade" }),
    position: doublePrecision("position").notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_queue_item_thread_position_idx").on(table.threadId, table.position)],
);

export type ChatQueueItemRow = typeof chatQueueItem.$inferSelect;

export const docRoom = pgTable("doc_room", {
  roomId: text("room_id").primaryKey(),
  yjsState: bytea("yjs_state"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const docRoomLease = pgTable(
  "doc_room_lease",
  {
    roomId: text("room_id").primaryKey(),
    holder: text("holder").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("doc_room_lease_expires_at_idx").on(table.expiresAt)],
);

export const canvasRoomState = pgTable("canvas_room_state", {
  roomId: text("room_id").primaryKey(),
  revision: integer("revision").notNull().default(1),
  appliedJson: text("applied_json").notNull().default("{}"),
  revoked: boolean("revoked").notNull().default(false),
});

export const canvasRoomLease = pgTable(
  "canvas_room_lease",
  {
    roomId: text("room_id").primaryKey(),
    holder: text("holder").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("canvas_room_lease_expires_at_idx").on(table.expiresAt)],
);

export const jwks = pgTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  alg: text("alg"),
  crv: text("crv"),
});

export const entitlement = pgTable(
  "entitlement",
  {
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    planId: text("plan_id").notNull(),
    seats: integer("seats").notNull().default(1),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.ownerType, table.ownerId] })],
);

export const billingSubscription = pgTable(
  "billing_subscription",
  {
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    provider: text("provider").notNull().default("stripe"),
    providerCustomerId: text("provider_customer_id").notNull(),
    providerSubscriptionId: text("provider_subscription_id").notNull().unique(),
    planId: text("plan_id").notNull(),
    status: text("status").notNull(),
    seats: integer("seats").notNull().default(1),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    paymentFailedAmountCents: integer("payment_failed_amount_cents"),
    paymentFailedCurrency: text("payment_failed_currency"),
    paymentFailedAt: timestamp("payment_failed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.ownerType, table.ownerId] })],
);

export const creditReservation = pgTable(
  "credit_reservation",
  {
    runId: text("run_id").primaryKey(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "restrict" }),
    credits: integer("credits").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_reservation_owner_idx").on(table.ownerType, table.ownerId),
    index("credit_reservation_member_idx").on(table.memberId),
    foreignKey({
      name: "credit_reservation_owner_fk",
      columns: [table.ownerType, table.ownerId],
      foreignColumns: [entitlement.ownerType, entitlement.ownerId],
    }).onDelete("cascade"),
  ],
);

export const creditUsage = pgTable(
  "credit_usage",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "restrict" }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    used: integer("used").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
  },
  (table) => [uniqueIndex("credit_usage_member_period_idx").on(table.memberId, table.periodStart)],
);

export const billingEvent = pgTable("billing_event", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const billingInvoice = pgTable(
  "billing_invoice",
  {
    id: text("id").primaryKey(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    status: text("status").notNull(),
    hostedUrl: text("hosted_url").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("billing_invoice_owner_idx").on(table.ownerType, table.ownerId)],
);

export type WorkspaceRow = typeof workspace.$inferSelect;
export type WorkspaceActivityRow = typeof workspaceActivity.$inferSelect;
export type WorkspaceShareLinkRow = typeof workspaceShareLink.$inferSelect;
export type NewWorkspaceRow = typeof workspace.$inferInsert;
export type MemberRow = typeof member.$inferSelect;
export type InvitationRow = typeof invitation.$inferSelect;
export type JwksRow = typeof jwks.$inferSelect;
export type EntitlementRow = typeof entitlement.$inferSelect;
export type CreditUsageRow = typeof creditUsage.$inferSelect;
export type BillingSubscriptionRow = typeof billingSubscription.$inferSelect;
export type BillingInvoiceRow = typeof billingInvoice.$inferSelect;

export const organizationSecret = pgTable(
  "organization_secret",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    useCase: text("use_case").$type<SecretUseCase>().notNull(),
    provider: text("provider").$type<ModelProvider>().notNull(),
    baseUrl: text("base_url"),
    modelName: text("model_name").notNull(),
    keyCiphertext: text("key_ciphertext").notNull(),
    keyMask: text("key_mask").notNull(),
    updatedByUserId: text("updated_by_user_id").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    lastFailureReason: text("last_failure_reason"),
    lastFailedAt: timestamp("last_failed_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.useCase] })],
);

export type OrganizationSecretRow = typeof organizationSecret.$inferSelect;

export const llmUsageEvent = pgTable(
  "llm_usage_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    memberId: text("member_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    runId: text("run_id"),
    messageId: text("message_id"),
    useCase: text("use_case").$type<SecretUseCase>().notNull(),
    provider: text("provider").$type<ModelProvider>().notNull(),
    model: text("model").notNull(),
    modelSource: text("model_source").$type<ModelSource>().notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    status: text("status").$type<LlmUsageStatus>().notNull(),
    errorReason: text("error_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("llm_usage_event_organization_created_idx").on(table.organizationId, table.createdAt),
    index("llm_usage_event_organization_model_created_idx").on(
      table.organizationId,
      table.provider,
      table.model,
      table.createdAt,
    ),
  ],
);

export type LlmUsageEventRow = typeof llmUsageEvent.$inferSelect;

export const agentRun = pgTable(
  "agent_run",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    messageId: text("message_id").notNull(),
    workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    userId: text("requested_by_user_id").notNull(),
    status: text("status").notNull().default("running"),
    abortReason: text("abort_reason"),
    leaseHolder: text("lease_holder"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_run_conversation_message_idx").on(table.conversationId, table.messageId),
    uniqueIndex("agent_run_running_conversation_idx")
      .on(table.conversationId)
      .where(sql`status = 'running'`),
    index("agent_run_conversation_created_idx").on(table.conversationId, table.createdAt),
    index("agent_run_lease_expires_at_idx").on(table.leaseExpiresAt),
  ],
);

export type AgentRunRow = typeof agentRun.$inferSelect;

export const helpIndexRecord = pgTable("help_index_record", {
  uuid: uuid("uuid").primaryKey(),
  groupId: text("group_id"),
  updatedAt: doublePrecision("updated_at").notNull(),
});

export const helpChunk = pgTable(
  "help_chunk",
  {
    id: uuid("id").primaryKey(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: 768 }).notNull(),
    embeddingModel: text("embedding_model").notNull(),
    title: text("title").notNull(),
    heading: text("heading").notNull(),
    anchor: text("anchor").notNull(),
    url: text("url").notNull(),
  },
  (table) => [
    index("help_chunk_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
);

export type HelpIndexRecordRow = typeof helpIndexRecord.$inferSelect;
export type HelpChunkRow = typeof helpChunk.$inferSelect;

export const commentThread = pgTable(
  "comment_thread",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    surface: text("surface").notNull(),
    blockId: text("block_id"),
    anchorStart: text("anchor_start"),
    anchorEnd: text("anchor_end"),
    shapeId: text("shape_id"),
    anchorX: doublePrecision("anchor_x"),
    anchorY: doublePrecision("anchor_y"),
    anchorQuote: text("anchor_quote").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("comment_thread_organization_id_idx").on(table.organizationId),
    index("comment_thread_workspace_id_idx").on(table.workspaceId),
  ],
);

export type CommentThreadRow = typeof commentThread.$inferSelect;

export const comment = pgTable(
  "comment",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => commentThread.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id").notNull(),
    body: text("body").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("comment_thread_id_idx").on(table.threadId)],
);

export type CommentRow = typeof comment.$inferSelect;

export const changeOutbox = pgTable(
  "change_outbox",
  {
    id: text("id").primaryKey(),
    surface: text("surface").notNull(),
    transactionId: text("transaction_id").notNull(),
    topic: text("topic").notNull(),
    keys: jsonb("keys").$type<string[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("change_outbox_surface_transaction_idx").on(table.surface, table.transactionId),
    index("change_outbox_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.deliveredAt} is null`),
  ],
);
