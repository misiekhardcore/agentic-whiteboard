import type { ChatThreadReader } from "@v2/capabilities";
import { createThreadStore } from "@v2/db";
import type { ThreadRecord, ThreadStore } from "@v2/db";

import { agentBaseUrl, agentHeaders } from "./agent-url";
import { databaseHandle } from "./database";

let store: ThreadStore | null = null;

export function threadStoreHandle(): ThreadStore {
  store ??= createThreadStore(databaseHandle);
  return store;
}

function threadStore(): ThreadStore {
  return threadStoreHandle();
}

function asIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function recordOf(row: ThreadRecord) {
  return {
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    workspaceId: row.workspaceId,
    workspaceName: row.workspaceName,
    title: row.title,
    branchedFromId: row.branchedFromId,
    branchedFromMessageId: row.branchedFromMessageId,
    archivedAt: asIso(row.archivedAt),
    deletedAt: asIso(row.deletedAt),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function deleteTranscriptAndRow(id: string): Promise<void> {
  let response: Response;

  try {
    response = await fetch(`${agentBaseUrl()}/threads/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: agentHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new Error(
      "The agent service is not answering, so the chat and its transcript were not removed.",
    );
  }

  if (!response.ok) {
    throw new Error("The chat could not be deleted. Nothing was removed; try again.");
  }
}

export function threadGateway(): ChatThreadReader {
  return {
    async findById(id) {
      const row = await threadStore().findById(id);
      return row === null ? null : recordOf(row);
    },

    async list(input) {
      return threadStore().listForUser(input);
    },

    async create(input) {
      const row = await threadStore().create(input);
      return recordOf(row);
    },

    async fork({ newThreadId, threadId, messageId }) {
      let response: Response;

      try {
        response = await fetch(
          `${agentBaseUrl()}/threads/${encodeURIComponent(newThreadId)}/fork`,
          {
            method: "POST",
            headers: agentHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({ sourceThreadId: threadId, messageId }),
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          },
        );
      } catch {
        throw new Error("The agent service is not answering, so the branch was not made.");
      }

      if (response.status === 404) return { ok: false, reason: "missing" };
      if (response.status === 409) return { ok: false, reason: "unfinished" };

      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error("The branch could not be made. Nothing changed; try again.");
      }

      const title =
        typeof body === "object" &&
        body !== null &&
        "title" in body &&
        typeof body.title === "string"
          ? body.title
          : "New chat";

      return { ok: true, title };
    },

    async rename(input) {
      const row = await threadStore().rename(input.id, input.title);
      return recordOf(row);
    },

    async setArchived(input) {
      const row = await threadStore().setArchived({
        id: input.id,
        archived: input.archived,
        deletedAt: input.deletedAt === null ? null : new Date(input.deletedAt),
      });

      return recordOf(row);
    },

    remove: deleteTranscriptAndRow,
  };
}
