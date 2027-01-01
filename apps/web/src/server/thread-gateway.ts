import type { ChatThreadReader } from "@v2/capabilities";
import { createThreadStore } from "@v2/db";
import type { ThreadRecord, ThreadStore } from "@v2/db";

import { deleteAgentThread, forkThread } from "./agent-client";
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
    memberId: row.memberId,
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
  let result: Awaited<ReturnType<typeof deleteAgentThread>>;

  try {
    result = await deleteAgentThread(id);
  } catch {
    throw new Error(
      "The agent service is not answering, so the chat and its transcript were not removed.",
    );
  }

  if (!result.ok) {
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
      return threadStore().listForMember(input);
    },

    async create(input) {
      const row = await threadStore().create(input);
      return recordOf(row);
    },

    async fork({ newThreadId, threadId, messageId }) {
      let result: Awaited<ReturnType<typeof forkThread>>;

      try {
        result = await forkThread({ newThreadId, sourceThreadId: threadId, messageId });
      } catch {
        throw new Error("The agent service is not answering, so the branch was not made.");
      }

      if (!result.ok) {
        if (result.status === 404) return { ok: false, reason: "missing" };
        if (result.status === 409) return { ok: false, reason: "unfinished" };
        throw new Error("The branch could not be made. Nothing changed; try again.");
      }

      return { ok: true, title: result.title };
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
