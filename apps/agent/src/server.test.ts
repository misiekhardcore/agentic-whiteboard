import { createServer } from "node:http";

import { AIMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { MemorySaver } from "@langchain/langgraph";
import { auditMatching } from "@v2/capabilities/testing";
import type { AgentThread } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import type { AgentStores } from "@v2/db";
import { seal } from "@v2/secrets";
import { describe, expect, it } from "vitest";

import { createToolCatalog } from "./agent/tools";
import { createAgentServer } from "./server";
import { call, trackServer, withServer } from "./test-support/agent-server";
import { aRun, memoryAgentStore } from "./test-support/memory-agent-store";
import { KEK, KEK_BASE64, aSecret, memorySecrets } from "./test-support/memory-secrets";
import { ScriptedChatModel, updatePlanReply } from "./test-support/scripted-model";

async function completionEndpoint(content: string) {
  const requests: Record<string, unknown>[] = [];
  const headers: (string | undefined)[] = [];

  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      const body = raw.length === 0 ? {} : (JSON.parse(raw) as Record<string, unknown>);
      requests.push(body);
      headers.push(request.headers.authorization);

      if (body.stream === true) {
        response.writeHead(200, { "content-type": "text/event-stream" });
        const chunk = {
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          created: 0,
          model: "org-model",
          choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
        };
        const done = {
          ...chunk,
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        };
        response.end(
          `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n`,
        );
        return;
      }

      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion",
          created: 0,
          model: "org-model",
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }),
      );
    });
  });
  trackServer(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The completion fixture did not bind a TCP port");
  }

  return { url: `http://127.0.0.1:${address.port}/v1`, requests, headers };
}

function scripted(replies: AIMessage[]) {
  const model = new ScriptedChatModel(replies);
  const checkpointer = new MemorySaver();

  return { model, checkpointer };
}

describe("the agent service's turn surface", () => {
  it("refuses to start without the channel credential", () => {
    const previous = process.env.AGENT_SERVICE_SECRET;
    delete process.env.AGENT_SERVICE_SECRET;

    try {
      expect(() => createAgentServer({ store: memoryAgentStore().store })).toThrow(
        /AGENT_SERVICE_SECRET/,
      );
    } finally {
      if (previous === undefined) delete process.env.AGENT_SERVICE_SECRET;
      else process.env.AGENT_SERVICE_SECRET = previous;
    }
  });

  it("refuses every route without the channel credential and runs nothing", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const { model, checkpointer } = scripted([new AIMessage("Never reached.")]);

    const statuses = await withServer(
      { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        const unauthenticated = (path: string, init: RequestInit = {}) =>
          fetch(`${url}${path}`, init).then((response) => response.status);

        return [
          await unauthenticated("/health"),
          await unauthenticated("/turns", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ runId: "run-1", text: "Read it." }),
          }),
          await unauthenticated("/threads/conversation-1"),
          await unauthenticated("/threads/conversation-1", { method: "DELETE" }),
          await unauthenticated("/runs/run-1/stop", { method: "POST" }),
          await unauthenticated("/approvals/decision", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ runId: "run-1", toolCallId: "call-1", decision: "approve" }),
          }),
          await fetch(`${url}/turns`, {
            method: "POST",
            headers: { authorization: "Bearer another-secret", "content-type": "application/json" },
            body: JSON.stringify({ runId: "run-1", text: "Read it." }),
          }).then((response) => response.status),
        ];
      },
    );

    expect(statuses).toEqual([401, 401, 401, 401, 401, 401, 401]);
    expect(model.calls).toHaveLength(0);
    expect(memory.runs.get("run-1")).toMatchObject({ status: "running", leaseHolder: null });
  });

  it("answers its health check and has no other surface", async () => {
    const health = await withServer({}, (url) => call(`${url}/health`));
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({ status: "ok", service: "agent" });

    const missing = await withServer({}, (url) => call(`${url}/`));
    expect(missing.status).toBe(404);
  });

  it("streams the AI SDK UI message stream and closes the run idle", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const { model, checkpointer } = scripted([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage("Hello from the document."),
    ]);

    const result = await withServer(
      { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "What does it say?" }),
        });

        const body = await response.text();
        const thread = await call(`${url}/threads/conversation-1`).then(
          (threadResponse) => threadResponse.json() as Promise<AgentThread>,
        );

        return { status: response.status, body, thread };
      },
    );

    expect(result.status).toBe(200);
    expect(result.body).toContain('"type":"text-start"');
    expect(result.body).toContain('"type":"text-delta"');
    expect(result.body).toContain("Hello from the document.");
    expect(result.body).toContain('"toolName":"update_plan"');
    expect(result.body).not.toContain('"type":"data-plan"');
    expect(result.body).not.toContain('"type":"start"');
    expect(result.body).not.toContain('"type":"finish"');

    expect(memory.runs.get("run-1")).toMatchObject({ status: "idle", leaseHolder: null });
    expect(result.thread).toMatchObject({
      runId: "run-1",
      status: "idle",
      abortReason: null,
    });
    expect(result.thread.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(result.thread.messages.at(-1)?.parts).toContainEqual({
      type: "text",
      text: "Hello from the document.",
    });
    expect(result.thread.messages.at(-1)?.parts[0]).toEqual(
      expect.objectContaining({
        type: "tool-update_plan",
        toolName: "update_plan",
        state: "output-available",
        input: {
          title: "Answer plan",
          steps: [{ title: "Answer the question", status: "pending" }],
        },
        output: {
          ok: true,
          plan: {
            title: "Answer plan",
            steps: [{ title: "Answer the question", status: "pending" }],
          },
        },
      }),
    );
  });

  it("runs the turn the web just opened", async () => {
    const memory = memoryAgentStore();
    const opened = new Date();
    memory.addRun(aRun({ createdAt: opened, updatedAt: opened }));

    const store: AgentStores = {
      ...memory.store,
      reapExpired: (now, graceSeconds = 0) => {
        const cutoff = now.getTime() - graceSeconds * 1_000;
        const due = [...memory.runs.values()].filter(
          (run) =>
            run.status === "running" &&
            (run.leaseExpiresAt === null
              ? run.createdAt.getTime() < cutoff
              : run.leaseExpiresAt.getTime() < cutoff),
        );

        for (const run of due) {
          memory.runs.set(run.id, {
            ...run,
            status: "interrupted",
            abortReason: "lease-expired",
          });
        }

        return Promise.resolve(due);
      },
    };

    const { model, checkpointer } = scripted([
      updatePlanReply("Read plan", ["Read the document"]),
      new AIMessage("Read it."),
    ]);

    const result = await withServer(
      { store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "What does it say?" }),
        });

        return { status: response.status, body: await response.text() };
      },
    );

    expect(result.status).toBe(200);
    expect(result.body).toContain("Read it.");
    expect(memory.runs.get("run-1")).toMatchObject({ status: "idle" });
  });

  it("parks an agent archive, then commits it when the person approves", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    const archived: { archived: boolean; actorUserId: string | null }[] = [];
    const workspaces = {
      findById: () =>
        Promise.resolve({
          id: "ws-1",
          name: "Product brief",
          organizationId: "org-1",
          docRoomId: "doc-1",
          archived: archived.length > 0,
          permission: "edit" as const,
        }),
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("not expected")),
      restoreWithinLimit: () => Promise.reject(new Error("not expected")),
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: (input: { archived: boolean; actorUserId: string | null }) => {
        archived.push(input);
        return Promise.resolve();
      },
      move: () => Promise.reject(new Error("not expected")),
      update: () => Promise.reject(new Error("not expected")),
    };
    const catalog = createToolCatalog({
      workspaces,
      rooms: createInMemoryRoomOwner({ rooms: [] }),
    });
    const { model, checkpointer } = scripted([
      updatePlanReply("Archive plan", ["Archive the workspace"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } }],
      }),
      new AIMessage("Archived."),
    ]);

    const result = await withServer(
      {
        store: memory.store,
        model,
        catalog,
        workspaces,
        checkpointer,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Archive this workspace" }),
        }).then((response) => response.text());

        const parked = memory.runs.get("run-1")?.status;
        const thread = (await call(`${url}/threads/conversation-1`).then((response) =>
          response.json(),
        )) as AgentThread;
        const toolCallId = "call-1";

        const answer = await call(`${url}/approvals/decision`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            runId: "run-1",
            toolCallId,
            decision: "approve",
            decidedByUserId: "user-ada",
          }),
        });

        return {
          parked,
          thread,
          answer: { status: answer.status, body: await answer.json() },
          after: memory.runs.get("run-1")?.status,
        };
      },
    );

    expect(result.parked).toBe("awaiting_approval");
    expect(result.thread.messages.at(-1)?.parts[0]).toEqual(
      expect.objectContaining({
        type: "tool-update_plan",
        toolName: "update_plan",
        state: "output-available",
        input: {
          title: "Archive plan",
          steps: [{ title: "Archive the workspace", status: "pending" }],
        },
      }),
    );
    expect(result.thread.messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({
        type: "tool-workspace_archive",
        toolCallId: "call-1",
        state: "approval-requested",
        input: { workspaceId: "ws-1" },
        approval: {
          id: "call-1",
          descriptor: "Archive a workspace; its document becomes read-only.",
        },
      }),
    );

    expect(archived).toEqual([
      {
        id: "ws-1",
        archived: true,
        actorUserId: "user-ada",
        audit: auditMatching({
          actorType: "AGENT",
          actorUserId: "user-ada",
          runId: "run-1",
          approvedByUserId: "user-ada",
        }),
      },
    ]);
    expect(result.answer).toEqual({ status: 200, body: { status: "idle" } });
    expect(result.after).toBe("idle");
  });

  it("refuses an approval answered by someone else, and one answered twice", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const workspaces = {
      findById: () =>
        Promise.resolve({
          id: "ws-1",
          name: "Product brief",
          organizationId: "org-1",
          docRoomId: "doc-1",
          archived: false,
          permission: "edit" as const,
        }),
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("not expected")),
      restoreWithinLimit: () => Promise.reject(new Error("not expected")),
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: () => Promise.resolve(),
      move: () => Promise.reject(new Error("not expected")),
      update: () => Promise.reject(new Error("not expected")),
    };
    const catalog = createToolCatalog({
      workspaces,
      rooms: createInMemoryRoomOwner({ rooms: [] }),
    });
    const { model, checkpointer } = scripted([
      updatePlanReply("Archive plan", ["Archive the workspace"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } }],
      }),
      new AIMessage("Archived."),
    ]);

    const result = await withServer(
      {
        store: memory.store,
        model,
        catalog,
        workspaces,
        checkpointer,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Archive this workspace" }),
        }).then((response) => response.text());

        const toolCallId = "call-1";
        const answer = (decidedByUserId: string) =>
          call(`${url}/approvals/decision`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              runId: "run-1",
              toolCallId,
              decision: "approve",
              decidedByUserId,
            }),
          });

        const stranger = await answer("user-grace");
        const first = await answer("user-ada");
        const second = await answer("user-ada");

        return {
          stranger: stranger.status,
          first: { status: first.status, body: await first.json() },
          second: second.status,
        };
      },
    );

    expect(result.stranger).toBe(403);
    expect(result.first).toEqual({ status: 200, body: { status: "idle" } });
    expect(result.second).toBe(409);
  });

  it("has no second copy of the transcript: a new process reads the checkpoint", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const { model, checkpointer } = scripted([
      updatePlanReply("Remember plan", ["Remember this"]),
      new AIMessage("Remembered."),
    ]);
    const shared = { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 };

    await withServer(shared, async (url) => {
      await call(`${url}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: "run-1", text: "Remember this." }),
      }).then((response) => response.text());
    });

    const thread = await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([]),
        checkpointer,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/threads/conversation-1`);
        return response.json() as Promise<AgentThread>;
      },
    );

    expect(thread.messages).toHaveLength(2);
  });

  it("answers a resend of a finished run with its terminal state", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const { model, checkpointer } = scripted([
      updatePlanReply("Done plan", ["Answer the question"]),
      new AIMessage("Done."),
    ]);

    const status = await withServer(
      { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        }).then((response) => response.text());

        const resend = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        });

        return { status: resend.status, body: await resend.json() };
      },
    );

    expect(status).toEqual({ status: 409, body: { status: "idle" } });
  });

  it("stops a run and cancels the in-flight model call within one heartbeat", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    class HangingModel extends ScriptedChatModel {
      override async _generate(
        messages: BaseMessage[],
        options?: { signal?: AbortSignal },
      ): Promise<ChatResult> {
        this.calls.push({ messages, signal: options?.signal });

        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The model call was cancelled.", "AbortError"));
          });
        });
      }
    }

    const hanging = new HangingModel([]);

    const result = await withServer(
      {
        store: memory.store,
        model: hanging,
        checkpointer: new MemorySaver(),
        heartbeatIntervalMs: 20,
      },
      async (url) => {
        const stream = call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Answer slowly." }),
        });

        while (memory.runs.get("run-1")?.leaseHolder === null) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }

        const stopped = await call(`${url}/runs/run-1/stop`, { method: "POST" });
        expect(stopped.status).toBe(200);

        await (await stream).text();

        return (await stopped.json()) as { status: string };
      },
    );

    expect(result.status).toBe("stopped");
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "stopped",
      abortReason: "stopped-by-person",
    });
    expect(hanging.calls).toHaveLength(1);
  });

  it("aborts a run when the person loses their membership", async () => {
    const memory = memoryAgentStore({ member: false });
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const { model, checkpointer } = scripted([new AIMessage("Never reached.")]);

    await withServer(
      { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Read it." }),
        }).then((response) => response.text());
      },
    );

    expect(memory.runs.get("run-1")).toMatchObject({
      status: "aborted",
      abortReason: "membership-removed",
    });
    expect(model.calls).toHaveLength(0);
  });

  it("marks a parked card unavailable when the person may no longer approve it", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const workspaces = {
      findById: () =>
        Promise.resolve({
          id: "ws-1",
          name: "Product brief",
          organizationId: "org-1",
          docRoomId: "doc-1",
          archived: false,
          permission: "edit" as const,
        }),
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("not expected")),
      restoreWithinLimit: () => Promise.reject(new Error("not expected")),
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: () => Promise.resolve(),
      move: () => Promise.reject(new Error("not expected")),
      update: () => Promise.reject(new Error("not expected")),
    };
    const catalog = createToolCatalog({
      workspaces,
      rooms: createInMemoryRoomOwner({ rooms: [] }),
    });
    const { model, checkpointer } = scripted([
      updatePlanReply("Archive plan", ["Archive the workspace"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } }],
      }),
    ]);

    const part = await withServer(
      {
        store: memory.store,
        model,
        catalog,
        workspaces,
        checkpointer,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Archive this workspace" }),
        }).then((response) => response.text());

        memory.setMembership(false);

        const thread = (await call(`${url}/threads/conversation-1`).then((response) =>
          response.json(),
        )) as AgentThread;

        return thread.messages
          .flatMap((message) => message.parts)
          .find((candidate) => "toolCallId" in candidate && candidate.toolCallId === "call-1");
      },
    );

    expect(part).toMatchObject({ state: "approval-requested", approval: { id: "call-1" } });

    const approval = part !== undefined && "approval" in part ? part.approval : undefined;
    const unavailableReason =
      typeof approval === "object" && approval !== null && "unavailableReason" in approval
        ? approval.unavailableReason
        : undefined;
    expect(String(unavailableReason)).toMatch(/no longer have access/i);
  });

  it("stops a resumed approval when the requester lost their membership before commit", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    const archived: unknown[] = [];
    const workspaces = {
      findById: () =>
        Promise.resolve({
          id: "ws-1",
          name: "Product brief",
          organizationId: "org-1",
          docRoomId: "doc-1",
          archived: false,
          permission: "edit" as const,
        }),
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("not expected")),
      restoreWithinLimit: () => Promise.reject(new Error("not expected")),
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: (input: unknown) => {
        archived.push(input);
        return Promise.resolve();
      },
      move: () => Promise.reject(new Error("not expected")),
      update: () => Promise.reject(new Error("not expected")),
    };
    const catalog = createToolCatalog({
      workspaces,
      rooms: createInMemoryRoomOwner({ rooms: [] }),
    });
    const { model, checkpointer } = scripted([
      updatePlanReply("Archive plan", ["Archive the workspace"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } }],
      }),
      new AIMessage("Archived."),
    ]);

    const store: AgentStores = {
      ...memory.store,
      reopenRun: async (runId, now) => {
        const reopened = await memory.store.reopenRun(runId, now);
        memory.setMembership(false);
        return reopened;
      },
    };

    const result = await withServer(
      { store, model, catalog, workspaces, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Archive this workspace" }),
        }).then((response) => response.text());

        const answer = await call(`${url}/approvals/decision`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            runId: "run-1",
            toolCallId: "call-1",
            decision: "approve",
            decidedByUserId: "user-ada",
          }),
        });

        const thread = (await call(`${url}/threads/conversation-1`).then((response) =>
          response.json(),
        )) as AgentThread;

        return { answer: { status: answer.status, body: await answer.json() }, thread };
      },
    );

    expect(result.answer).toEqual({ status: 200, body: { status: "aborted" } });
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "aborted",
      abortReason: "membership-removed",
    });
    expect(archived).toEqual([]);
    expect(result.thread.messages.flatMap((message) => message.parts)).not.toContainEqual(
      expect.objectContaining({ state: "approval-requested" }),
    );
  });

  it("fails the run readably when no model is configured", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    const result = await withServer(
      { store: memory.store, model: null, checkpointer: new MemorySaver() },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        });

        return { status: response.status, body: await response.json() };
      },
    );

    expect(result.status).toBe(503);
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "model-not-configured",
    });
  });

  it("tells the person a conversation is too long instead of relaying the provider's error", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    class TooLargeModel extends ScriptedChatModel {
      override _generate(
        messages: BaseMessage[],
        options?: { signal?: AbortSignal },
      ): Promise<ChatResult> {
        this.calls.push({ messages, signal: options?.signal });
        return Promise.reject(
          Object.assign(
            new Error(
              "Request too large for model `llama-3.3-70b-versatile` on tokens per minute (TPM): " +
                "Limit 8000, Requested 8612, please reduce your message size and try again.",
            ),
            { status: 413 },
          ),
        );
      }
    }

    const result = await withServer(
      {
        store: memory.store,
        model: new TooLargeModel([]),
        checkpointer: new MemorySaver(),
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "What is on my board?" }),
        });

        return response.text();
      },
    );

    expect(result).not.toContain("8612");
    expect(result).toContain("more than the model can take");
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "conversation-too-long",
    });
  });

  it("fails the turn readably when the model throws an unknown error", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    class ThrowingModel extends ScriptedChatModel {
      override _generate(
        messages: BaseMessage[],
        options?: { signal?: AbortSignal },
      ): Promise<ChatResult> {
        this.calls.push({ messages, signal: options?.signal });
        return Promise.reject(new Error("Invalid API key sk-secret-provider-text"));
      }
    }

    const result = await withServer(
      {
        store: memory.store,
        model: new ThrowingModel([]),
        checkpointer: new MemorySaver(),
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        });

        return response.text();
      },
    );

    expect(result).not.toContain("sk-secret-provider-text");
    expect(result).toContain("The agent failed before it finished. Try again.");
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "service-error",
    });
  });

  it("runs the first tool even when the prompt already costs more than a run reserves", async () => {
    const memory = memoryAgentStore();
    memory.addRun(
      aRun({ conversationId: "conversation-1", messageId: "message-1", inputTokens: 20_000 }),
    );
    const { model, checkpointer } = scripted([
      updatePlanReply("Read plan", ["Read the document"]),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "doc_read",
            args: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      }),
      new AIMessage("The document is empty."),
    ]);

    const result = await withServer(
      { store: memory.store, model, checkpointer, heartbeatIntervalMs: 60_000 },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "What does it say?" }),
        });

        return response.text();
      },
    );

    expect(result).toContain('"type":"tool-input-available"');
    expect(result).not.toContain("The call was cancelled");
    expect(memory.runs.get("run-1")).toMatchObject({ status: "idle", abortReason: null });
  });

  it("runs a turn with the organization's stored chat secret", async () => {
    const endpoint = await completionEndpoint("From the stored secret.");
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const secrets = memorySecrets([
      aSecret({
        provider: "openai",
        baseUrl: endpoint.url,
        modelName: "org-model",
        keyCiphertext: seal("org-secret-key", { kek: KEK, organizationId: "org-1" }),
      }),
    ]);

    const result = await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        env: {
          MODEL_KEY_KEK: KEK_BASE64,
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "What does the secret say?" }),
        });

        return { status: response.status, body: await response.text() };
      },
    );

    expect(result.status).toBe(200);
    expect(result.body).toContain("From the stored secret.");
    expect(endpoint.requests[0]?.model).toBe("org-model");
    expect(endpoint.headers[0]).toBe("Bearer org-secret-key");
  });

  it("fails a run with model-key-unreadable when the organization key cannot be opened", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const secrets = memorySecrets([
      aSecret({
        keyCiphertext: seal("org-secret-key", { kek: KEK, organizationId: "another-org" }),
      }),
    ]);

    const result = await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        env: {
          MODEL_KEY_KEK: KEK_BASE64,
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        });

        return { status: response.status, body: await response.json() };
      },
    );

    expect(result.status).toBe(503);
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "model-key-unreadable",
    });
  });

  it("fails a run with model-base-url-missing when the organization secret has no base URL", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const secrets = memorySecrets([aSecret({ baseUrl: null })]);

    const result = await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        env: {
          MODEL_KEY_KEK: KEK_BASE64,
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Go." }),
        });

        return { status: response.status, body: (await response.json()) as { error?: string } };
      },
    );

    expect(result.status).toBe(503);
    expect(result.body.error).toContain("base URL");
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "model-base-url-missing",
    });
  });

  it("reads a thread without building a model from an incomplete deployment environment", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));

    const status = await withServer(
      {
        store: memory.store,
        model: null,
        checkpointer: new MemorySaver(),
        env: {
          TITLE_AI_PROVIDER: "groq",
          TITLE_AI_MODEL: "title-model",
          GROQ_BASE_URL: "",
        },
      },
      (url) => call(`${url}/threads/conversation-1`).then((response) => response.status),
    );

    expect(status).toBe(200);
  });

  it("answers a missing run and an unknown stop with 404", async () => {
    const memory = memoryAgentStore();
    const { model, checkpointer } = scripted([]);

    const result = await withServer({ store: memory.store, model, checkpointer }, async (url) => {
      const turn = await call(`${url}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: "run-missing", text: "Go." }),
      });
      const stop = await call(`${url}/runs/run-missing/stop`, { method: "POST" });

      return { turn: turn.status, stop: stop.status };
    });

    expect(result).toEqual({ turn: 404, stop: 404 });
  });
});
