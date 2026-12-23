import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type {
  BillingGateway,
  ChatThreadReader,
  ChatThreadRecord,
  HelpSearchPort,
  WorkspaceReader,
} from "@v2/capabilities";
import { required } from "@v2/config/env/read";
import type { Environment } from "@v2/config/env/read";
import type { AuditRecorder } from "@v2/contracts";
import {
  createAgentStore,
  createBillingStore,
  createDatabase,
  createSecretStore,
  createThreadStore,
  createUsageStore,
  createWorkspaceStore,
  helpStores,
} from "@v2/db";
import type {
  AgentRun,
  AgentStores,
  LlmUsageStores,
  SecretStores,
  ThreadRecord,
  ThreadStores,
} from "@v2/db";
import { createRoomClient, serviceFromEnvironment } from "@v2/room-client";

import { agentBilling } from "../agent/billing";
import { createPostgresCheckpointer } from "../agent/checkpoint";
import { agentWorkspaces, createToolCatalog } from "../agent/tools";
import type { AgentRunContext, ToolCatalog } from "../agent/tools";
import { helpEmbeddingsFromEnvironment } from "../help/embeddings";
import { createHelpSearcher } from "../help/vector-store";

const LEASE_SECONDS = 30;
const HEARTBEAT_INTERVAL_MS = 10_000;
const REAP_INTERVAL_MS = 30_000;
export const REAP_GRACE_SECONDS = 60;

export type AgentServerOptions = {
  secret?: string;
  store?: AgentStores;
  model?: BaseChatModel | null;
  titleModel?: BaseChatModel | null;
  catalog?: ToolCatalog;
  help?: HelpSearchPort;
  workspaces?: WorkspaceReader;
  checkpointer?: BaseCheckpointSaver;
  threads?: ThreadStores;
  now?: () => Date;
  newId?: () => string;
  secrets?: SecretStores;
  usage?: LlmUsageStores;
  env?: Environment;
  heartbeatIntervalMs?: number;
  reapIntervalMs?: number;
  leaseSeconds?: number;
};

export type Resolved = {
  store: AgentStores;
  model: BaseChatModel | null | undefined;
  titleModel: BaseChatModel | null | undefined;
  secrets: SecretStores | null;
  usage: LlmUsageStores | null;
  env: Environment;
  catalog: ToolCatalog;
  checkpointer: BaseCheckpointSaver | null;
  threads: ThreadStores | null;
  now: () => Date;
  newId: () => string;
  leaseSeconds: number;
  heartbeatIntervalMs: number;
};

export type AgentService = {
  dependencies(): Resolved;
};

export function serviceSecret(options: AgentServerOptions = {}): string {
  return (
    options.secret ??
    required(
      process.env,
      "AGENT_SERVICE_SECRET",
      "it authenticates the web app's calls to the agent.",
    )
  );
}

function agentThreadReader(port: ThreadStores): ChatThreadReader {
  const recordOf = (row: ThreadRecord): ChatThreadRecord => ({
    id: row.id,
    memberId: row.memberId,
    workspaceId: row.workspaceId,
    workspaceName: row.workspaceName,
    title: row.title,
    branchedFromId: row.branchedFromId,
    branchedFromMessageId: row.branchedFromMessageId,
    archivedAt: row.archivedAt === null ? null : row.archivedAt.toISOString(),
    deletedAt: row.deletedAt === null ? null : row.deletedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

  return {
    findById: async (id) => {
      const row = await port.findById(id);
      return row === null ? null : recordOf(row);
    },
    list: (input) => port.listForMember(input),
    create: async (input) => recordOf(await port.create(input)),
    fork: () => Promise.reject(new Error("chat_thread_branch is answered by the web app")),
    rename: async (input) => recordOf(await port.rename(input.id, input.title)),
    setArchived: async (input) =>
      recordOf(
        await port.setArchived({
          id: input.id,
          archived: input.archived,
          deletedAt: input.deletedAt === null ? null : new Date(input.deletedAt),
        }),
      ),
    remove: (id) => port.remove(id),
  };
}

export function contextOf(run: AgentRun): AgentRunContext {
  return {
    runId: run.id,
    conversationId: run.conversationId,
    messageId: run.messageId,
    workspaceId: run.workspaceId,
    organizationId: run.organizationId,
    memberId: run.memberId,
    userId: run.userId,
  };
}

async function purgeExpiredThreads(deps: Resolved | null): Promise<void> {
  if (deps === null || deps.threads === null) return;

  const due = await deps.threads.expired(deps.now());

  for (const thread of due) {
    try {
      await deps.checkpointer?.deleteThread(thread.id);
      await deps.threads.remove(thread.id);
    } catch {
      continue;
    }
  }
}

export function createAgentService(options: AgentServerOptions = {}): AgentService {
  let resolved: Resolved | null = null;

  function dependencies(): Resolved {
    if (resolved !== null) return resolved;

    let databaseUrl: string | undefined;
    if (options.store === undefined) {
      databaseUrl = required(
        process.env,
        "DATABASE_URL",
        "it holds the agent's runs, threads and checkpoints.",
      );
    }

    let databaseHandle: ReturnType<typeof createDatabase> | undefined;
    let store: AgentStores;
    let checkpointer: BaseCheckpointSaver | null | undefined = options.checkpointer;
    if (options.store === undefined) {
      databaseUrl = required(process.env, "DATABASE_URL", "it holds the agent's runs, threads and checkpoints.");
      databaseHandle = createDatabase(databaseUrl);
      store = createAgentStore(databaseHandle);
      if (checkpointer === undefined) {
        checkpointer = createPostgresCheckpointer(databaseUrl);
      }
    } else {
      store = options.store;
    }
    let audit: AuditRecorder | undefined;

    function workspaces(): WorkspaceReader {
      if (options.workspaces !== undefined) return options.workspaces;

      if (databaseHandle === undefined) {
        return agentWorkspaces({
          findById: () => Promise.reject(new Error("workspace_read needs the database store")),
          list: () => Promise.reject(new Error("workspace_list needs the database store")),
          countActive: () => Promise.resolve(0),
          createWithinLimit: () =>
            Promise.reject(new Error("workspace_create needs the database store")),
          restoreWithinLimit: () =>
            Promise.reject(new Error("workspace_restore needs the database store")),
          remove: () => Promise.reject(new Error("workspace_delete needs the database store")),
          setArchived: () =>
            Promise.reject(new Error("workspace.setArchived was not expected in this test")),
          move: () => Promise.reject(new Error("workspace_move needs the database store")),
          update: () => Promise.reject(new Error("workspace_update needs the database store")),
        });
      }

      const workspaceStore = createWorkspaceStore(databaseHandle);
      audit = workspaceStore.audit;
      return agentWorkspaces(workspaceStore);
    }

    function billing(): BillingGateway | undefined {
      return databaseHandle === undefined
        ? undefined
        : agentBilling(createBillingStore(databaseHandle));
    }

    function help(): HelpSearchPort | undefined {
      if (options.help !== undefined) return options.help;
      if (databaseHandle === undefined) return undefined;

      const embeddings = helpEmbeddingsFromEnvironment();
      if (embeddings === null) return undefined;

      return createHelpSearcher({
        store: helpStores(databaseHandle.database),
        queryEmbeddings: embeddings.query,
      });
    }

    const now = options.now ?? (() => new Date());
    const newId = options.newId ?? (() => crypto.randomUUID());
    const resolvedCheckpointer = checkpointer === undefined ? null : checkpointer;
    const threads =
      options.threads ?? (databaseHandle === undefined ? null : createThreadStore(databaseHandle));
    const env = options.env ?? process.env;
    const secrets =
      options.secrets ?? (databaseHandle === undefined ? null : createSecretStore(databaseHandle));
    const usage =
      options.usage ?? (databaseHandle === undefined ? null : createUsageStore(databaseHandle));
    const model = options.model;
    const titleModel = options.titleModel;

    const catalog =
      options.catalog ??
      createToolCatalog({
        workspaces: workspaces(),
        billing: billing(),
        help: help(),
        rooms: createRoomClient({
          doc: serviceFromEnvironment(process.env, {
            url: "DOC_SERVICE_URL",
            internalUrl: "DOC_SERVICE_INTERNAL_URL",
            secret: "DOC_SERVICE_SECRET",
          }),
          canvas: serviceFromEnvironment(process.env, {
            url: "CANVAS_SERVICE_URL",
            internalUrl: "CANVAS_SERVICE_INTERNAL_URL",
            secret: "CANVAS_SERVICE_SECRET",
          }),
        }),
        audit,
        threads: threads === null ? undefined : agentThreadReader(threads),
      });

    resolved = {
      store,
      model,
      titleModel,
      secrets,
      usage,
      env,
      catalog,
      checkpointer: resolvedCheckpointer,
      threads,
      now,
      newId,
      leaseSeconds: options.leaseSeconds ?? LEASE_SECONDS,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS,
    };

    const reaper = setInterval(() => {
      void resolved?.store.reapExpired(resolved.now(), REAP_GRACE_SECONDS).catch(() => undefined);
      void purgeExpiredThreads(resolved).catch(() => undefined);
    }, options.reapIntervalMs ?? REAP_INTERVAL_MS);
    reaper.unref();

    return resolved;
  }

  return { dependencies };
}
