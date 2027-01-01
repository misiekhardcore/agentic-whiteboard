import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "./absent-ports";
import { AGENT_ANSWERS, AGENT_CALL } from "./agent-answer";
import type { WorkspaceShareReader, CapabilityContext } from "./context";
import { capabilities } from "./registry";

import { isPreparedCall } from "./index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

type AnsweringCapability = (typeof capabilities)[number] & { name: keyof typeof AGENT_ANSWERS };

const answering = capabilities.filter(
  (capability): capability is AnsweringCapability => capability.name in AGENT_ANSWERS,
);

const organizationOwned = capabilities.filter((capability) =>
  /^(billing|organization|member)_/.test(capability.name),
);

const shares: WorkspaceShareReader = {
  find: () => Promise.resolve(null),
  create: () => Promise.reject(new Error("workspace_share_create was not expected")),
  revoke: () => Promise.reject(new Error("workspace_share_revoke was not expected")),
  resolve: () => Promise.resolve(null),
};

const context = (actor: Actor): CapabilityContext => ({ actor, ...absentPorts, shares });

const argsFor: Record<string, unknown> = {
  billing_read: {},
  billing_checkout: { planId: "pro" },
  billing_portal: {},
  run_budget: {},
  run_reserve: { runId: "run-1" },
  run_settle: { runId: "run-1", inputTokens: 1, outputTokens: 1 },
  organization_read: {},
  organization_create: { name: "Orbit" },
  member_invite: { email: "grace@example.com", role: "member" },
  member_remove: { memberId: "member-2" },
  member_changeRole: { memberId: "member-2", role: "admin" },
  organization_update: { name: "Orbit" },
  organization_secret_read: {},
  organization_secret_write: {
    useCase: "chat",
    provider: "openai",
    baseUrl: null,
    modelName: "gpt-4.1-mini",
    key: "sk-live-0000",
  },
  profile_read: {},
  profile_update: { name: "Dana" },
  preferences_update: { theme: "dark" },
  password_change: { currentPassword: "old-password", newPassword: "new-password" },
  session_revokeAll: {},
  organization_list: {},
  doc_connection: { workspaceId: "ws-1" },
  doc_save: { workspaceId: "ws-1" },
  workspace_share_create: { workspaceId: "ws-1" },
  workspace_share_revoke: { workspaceId: "ws-1" },
  export_document: { workspaceId: "ws-1" },
  export_canvas: { workspaceId: "ws-1" },
  chat_thread_create: { workspaceId: "ws-1" },
  chat_thread_list: {},
  chat_thread_read: { threadId: "thread-1" },
  chat_thread_branch: { threadId: "thread-1", messageId: "message-1" },
  chat_thread_archive: { threadId: "thread-1" },
  chat_thread_restore: { threadId: "thread-1" },
  chat_thread_delete: { threadId: "thread-1" },
  chat_queue_list: { threadId: "thread-1" },
  chat_queue_add: { threadId: "thread-1", text: "Next" },
  chat_queue_edit: { threadId: "thread-1", itemId: "q-1", text: "Next" },
  chat_queue_remove: { threadId: "thread-1", itemId: "q-1" },
  chat_queue_reorder: { threadId: "thread-1", ids: ["q-1"] },
  chat_queue_sendNow: { threadId: "thread-1", itemId: "q-1" },
  chat_queue_resume: { threadId: "thread-1" },
  chat_queue_pause: { threadId: "thread-1" },
};

const chatThreadCapabilities = capabilities.filter((capability) =>
  capability.name.startsWith("chat_thread_"),
);

describe("how the agent is answered instead of acting", () => {
  it("admits the agent's call in authorize and answers it in run", async () => {
    for (const capability of answering) {
      const input = argsFor[capability.name];
      expect(input, capability.name).toBeDefined();

      const authorization = await capability.call.authorize(context(agent), input);

      expect(isPreparedCall(authorization), capability.name).toBe(true);
      if (!isPreparedCall(authorization)) throw new Error(`expected ${capability.name} to admit`);
      expect(authorization.row, capability.name).toBe(AGENT_CALL);

      const result = await capability.call.invoke(context(agent), input);

      expect(result, capability.name).toMatchObject({ ok: false, code: "forbidden" });
      if (result.ok) throw new Error(`expected ${capability.name} to be answered`);
      expect(result.error, capability.name).toBe(AGENT_ANSWERS[capability.name]);
    }
  });

  it("answers every organization-owned capability instead of acting", () => {
    expect(organizationOwned.length).toBeGreaterThan(0);

    for (const capability of organizationOwned) {
      expect(Object.keys(AGENT_ANSWERS), capability.name).toContain(capability.name);
    }
  });

  it("answers a person's call with the operation, never the agent's text", async () => {
    const docSave = capabilities.find((candidate) => candidate.name === "doc_save");
    if (docSave === undefined) throw new Error("expected the capabilities to include doc_save");
    const result = await docSave.call.invoke(
      {
        ...context(person),
        workspaces: {
          ...absentPorts.workspaces,
          findById: () => Promise.resolve(null),
        },
      },
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    if (result.ok) throw new Error("expected the save to find nothing");
    expect(result.error).not.toBe(AGENT_ANSWERS["doc_save"]);
  });

  it("answers every chat thread capability with the chat actions but the rename", () => {
    expect(chatThreadCapabilities).toHaveLength(8);

    const answered = chatThreadCapabilities.filter(
      (capability) => capability.name in AGENT_ANSWERS,
    );
    expect(answered.map((capability) => capability.name)).not.toContain("chat_thread_rename");
    expect(answered).toHaveLength(7);

    for (const capability of answered) {
      expect(AGENT_ANSWERS[capability.name as keyof typeof AGENT_ANSWERS]).toContain(
        "chat actions",
      );
      expect(capability.approval, capability.name).toBeUndefined();
    }
  });

  it("keeps every answer as markdown text that links its way out", () => {
    const answerable = Object.values(AGENT_ANSWERS);

    expect(answerable.length).toBeGreaterThan(0);

    for (const answer of answerable) {
      expect(answer.trim().length).toBeGreaterThan(0);
    }

    for (const capability of organizationOwned) {
      expect(AGENT_ANSWERS[capability.name as keyof typeof AGENT_ANSWERS]).toMatch(
        /\[[^\]]+\]\(\/dashboard\/(billing|organization)\)/,
      );
    }
  });
});

describe("the unavailable ports the other suites spread in", () => {
  it("fails loudly when a test reaches a port it did not provide", () => {
    expect(() => absentPorts.organizations.facts("user-1")).toThrow(
      "A port this caller did not provide was touched.",
    );
    expect(() => absentPorts.billing.context({ memberId: "member-1" })).toThrow();
  });
});
