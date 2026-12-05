import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** Raw Yjs updates and other binary projections. */
const bytea = customType<{ data: Buffer; notNull: false; default: false }>({
  dataType() {
    return "bytea";
  },
});

/**
 * Identity is better-auth's, so these tables use its model and field names; the
 * drizzle adapter looks a table up by model name (`user`, `session`, …) and a
 * field up by its camelCase name. A session is a row: signing out deletes it,
 * so a copied cookie has nothing left to authenticate.
 */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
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

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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
  },
  (table) => [
    index("member_user_id_idx").on(table.userId),
    uniqueIndex("member_org_user_idx").on(table.organizationId, table.userId),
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
    index("invitation_org_id_idx").on(table.organizationId),
    // One live invitation per address per organization. better-auth refuses a
    // second invite for the same address, but two admins inviting at once would
    // otherwise race past that check and leave two pending rows for one seat.
    uniqueIndex("invitation_pending_org_email_idx")
      .on(table.organizationId, sql`lower(${table.email})`)
      .where(sql`status = 'pending'`),
  ],
);

/**
 * The skeleton's metadata row. It is what `workspace.read` authorizes against;
 * the document itself lives in the room owner, never in this table.
 */
export const workspace = pgTable(
  "workspace",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    name: text("name").notNull(),
    /** The card's preview sentence and what the index searches besides the name. */
    description: text("description"),
    /** The stage; archiving is separate, so an archived row keeps its stage. */
    status: text("status").notNull().default("PLANNING"),
    docRoomId: text("doc_room_id").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("workspace_account_id_idx").on(table.accountId)],
);

/**
 * One recorded change to a workspace, append-only. The index reads the newest
 * row per workspace as its "last activity"; lifecycle writes record the row in
 * the same transaction as the change, so a card cannot claim an edit that never
 * committed. Content writes join as their own kinds with the surfaces slice.
 */
export const workspaceActivity = pgTable(
  "workspace_activity",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** The person; null when the row records the account rather than a person. */
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("workspace_activity_workspace_created_idx").on(table.workspaceId, table.createdAt),
  ],
);

/**
 * The durable copy of a document room: the Yjs state a room loads when it
 * opens. Only the document room owner writes this table; nothing else may
 * update a document body. The content revision lives inside the Yjs state, not
 * in a second column that could disagree with it.
 */
export const docRoom = pgTable("doc_room", {
  roomId: text("room_id").primaryKey(),
  yjsState: bytea("yjs_state"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Which document service instance holds a room. A live lease is exclusive, so a
 * second instance refuses the room instead of letting two owners overwrite each
 * other; an expired lease can be taken over by the next instance.
 */
export const docRoomLease = pgTable(
  "doc_room_lease",
  {
    roomId: text("room_id").primaryKey(),
    holder: text("holder").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("doc_room_lease_expires_at_idx").on(table.expiresAt)],
);

/**
 * The key set better-auth's `jwt` plugin signs identity tokens with. The private
 * half never leaves the auth database and is stored encrypted with the auth
 * secret; the public half is what `/api/auth/jwks` publishes, and what every
 * verifier — `@v2/identity` — reads. Ed25519 only.
 */
export const jwks = pgTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  alg: text("alg"),
  crv: text("crv"),
});

/**
 * What one billing owner may use right now. The key is `(owner_type, owner_id)`,
 * so a person's own plan and every organization's plan are independent rows;
 * `owner_type` is `person` or `organization`. Only the webhook path writes it,
 * and a trigger grants the free plan when a person or an organization is
 * created.
 */
export const entitlement = pgTable(
  "entitlement",
  {
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    planId: text("plan_id").notNull(),
    seats: integer("seats").notNull().default(1),
    /** Credits consumed in the stored period; a new period starts again at zero. */
    creditsUsed: integer("credits_used").notNull().default(0),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.ownerType, table.ownerId] })],
);

/**
 * Our mirror of the provider's subscription, one row per billing owner. The
 * provider's event id is the only writer; a checkout return proves nothing.
 */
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

/** One provider delivery already applied, keyed by the provider's event id. */
export const billingEvent = pgTable("billing_event", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One billed period, with the provider's hosted copy of the invoice. */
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
export type NewWorkspaceRow = typeof workspace.$inferInsert;
export type MemberRow = typeof member.$inferSelect;
export type InvitationRow = typeof invitation.$inferSelect;
export type JwksRow = typeof jwks.$inferSelect;
export type EntitlementRow = typeof entitlement.$inferSelect;
export type BillingSubscriptionRow = typeof billingSubscription.$inferSelect;
export type BillingInvoiceRow = typeof billingInvoice.$inferSelect;

/**
 * One turn of an agent conversation. The row is the control plane: it names the
 * person the run acts for, the account and workspace it is scoped to, the lease
 * that says which process may advance it, its token usage and its terminal
 * state. The transcript is never here — the LangGraph checkpointer owns it.
 *
 * `(conversation_id, message_id)` is unique because a resend is the same turn.
 * The partial unique index on a running conversation makes "one live turn per
 * conversation" a fact of the schema rather than a read-then-write race.
 */
export const agentRun = pgTable(
  "agent_run",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    messageId: text("message_id").notNull(),
    workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    requestedByUserId: text("requested_by_user_id").notNull(),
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

/**
 * One parked agent call: the durable half of the graph's interrupt. The row
 * holds the capability, the exact input the commit will run with, the card the
 * person answered and who answered it. `(run_id, tool_call_id)` is unique so a
 * node that re-runs after the interrupt does not ask twice.
 *
 * Expiry is a column, not a sweep: a card older than `expires_at` is stale when
 * it is read, so a process that was down for a day cannot apply it on restart.
 */
export const agentApproval = pgTable(
  "agent_approval",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agentRun.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    capability: text("capability").notNull(),
    approval: text("approval").notNull(),
    input: jsonb("input").notNull(),
    card: jsonb("card").notNull(),
    status: text("status").notNull().default("pending"),
    requestedByUserId: text("requested_by_user_id").notNull(),
    decidedByUserId: text("decided_by_user_id"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("agent_approval_run_call_idx").on(table.runId, table.toolCallId),
    index("agent_approval_conversation_status_idx").on(table.conversationId, table.status),
  ],
);

export type AgentApprovalRow = typeof agentApproval.$inferSelect;
