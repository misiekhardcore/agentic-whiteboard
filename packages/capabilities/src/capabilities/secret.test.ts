import type { Actor, ModelProvider } from "@v2/contracts";
import { open } from "@v2/secrets";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { CapabilityContext, OrganizationGateway, OrganizationSecretRecord } from "../context";
import { invoke, isPreparedCall, organizationSecretRead, organizationSecretWrite } from "../index";

const KEK = Buffer.alloc(32, 7);
const KEK_BASE64 = KEK.toString("base64");
const SAVED_AT = new Date("2026-12-15T09:00:00Z");
const FAILED_AT = new Date("2026-12-15T09:05:00Z");

const owner: Actor = {
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
  memberId: "member-1",
};
const admin: Actor = {
  type: "user",
  userId: "user-2",
  organizationId: "org-1",
  memberId: "member-2",
};
const member: Actor = {
  type: "user",
  userId: "user-3",
  organizationId: "org-1",
  memberId: "member-3",
};
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-1",
  memberId: "member-1",
};

const chatSecret: OrganizationSecretRecord = {
  organizationId: "org-1",
  useCase: "chat",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  modelName: "gpt-4.1-mini",
  keyCiphertext: "v1:chat-ciphertext",
  keyMask: "••••1234",
  updatedByUserId: "user-1",
  updatedAt: SAVED_AT,
  lastFailureReason: "model-unauthorized: invalid api key",
  lastFailedAt: FAILED_AT,
};

const titleSecret: OrganizationSecretRecord = {
  organizationId: "org-1",
  useCase: "title",
  provider: "gemini",
  baseUrl: null,
  modelName: "gemini-2.0-flash",
  keyCiphertext: "v1:title-ciphertext",
  keyMask: "••••5678",
  updatedByUserId: "user-1",
  updatedAt: SAVED_AT,
  lastFailureReason: null,
  lastFailedAt: null,
};

type TestGateway = OrganizationGateway & {
  saved: OrganizationSecretRecord[];
};

function gateway(
  role: "owner" | "admin" | "member",
  records: OrganizationSecretRecord[] = [],
): TestGateway {
  const saved: OrganizationSecretRecord[] = [];
  const base: OrganizationGateway = {
    facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 1 }),
    view: () => Promise.resolve(null),
    membership: () =>
      Promise.resolve({
        memberId: "member-1",
        organizationId: "org-1",
        userId: "user-1",
        role,
        personal: false,
      }),
    member: () => Promise.resolve(null),
    create: () => Promise.resolve(),
    invite: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    changeRole: () => Promise.resolve(),
    rename: () => Promise.resolve(),
    setLogo: () => Promise.resolve(),
    secrets: () => Promise.resolve(records),
    saveSecret: (next) => {
      saved.push(next);
      return Promise.resolve();
    },
  };

  return { ...base, saved };
}

function context(actor: Actor, organizations: OrganizationGateway): CapabilityContext {
  return { actor, organizations };
}

const previousKek = process.env.MODEL_KEY_KEK;

beforeEach(() => {
  process.env.MODEL_KEY_KEK = KEK_BASE64;
});

afterEach(() => {
  if (previousKek === undefined) delete process.env.MODEL_KEY_KEK;
  else process.env.MODEL_KEY_KEK = previousKek;
});

describe("organization.secret.read", () => {
  it("returns unconfigured views when the organization has no secrets", async () => {
    const result = await invoke(organizationSecretRead, context(owner, gateway("owner")), {});

    expect(result).toMatchObject({
      ok: true,
      view: {
        chat: {
          mask: "",
          provider: "openai",
          baseUrl: null,
          modelName: "",
          configured: false,
          lastFailureReason: null,
          lastFailedAt: null,
        },
        title: {
          mask: "",
          provider: "openai",
          baseUrl: null,
          modelName: "",
          configured: false,
          lastFailureReason: null,
          lastFailedAt: null,
        },
      },
    });
  });

  it("returns the safe views for chat and title with no key or ciphertext", async () => {
    for (const actor of [owner, admin, member]) {
      const result = await invoke(
        organizationSecretRead,
        context(actor, gateway("owner", [chatSecret, titleSecret])),
        {},
      );

      expect(result).toMatchObject({
        ok: true,
        view: {
          chat: {
            mask: "••••1234",
            provider: "openai",
            baseUrl: "https://api.openai.com/v1",
            modelName: "gpt-4.1-mini",
            configured: true,
            lastFailureReason: "model-unauthorized: invalid api key",
            lastFailedAt: FAILED_AT.toISOString(),
          },
          title: {
            mask: "••••5678",
            provider: "gemini",
            baseUrl: null,
            modelName: "gemini-2.0-flash",
            configured: true,
            lastFailureReason: null,
            lastFailedAt: null,
          },
        },
      });
      if (!result.ok) throw new Error("expected the read to succeed");
      expect(result.view).not.toHaveProperty("key");
      expect(JSON.stringify(result)).not.toContain(chatSecret.keyCiphertext);
      expect(JSON.stringify(result)).not.toContain(titleSecret.keyCiphertext);
    }
  });
});

describe("organization.secret.write", () => {
  it("seals a chat key, stores the last four characters and records who saved it", async () => {
    const organizations = gateway("owner");

    const result = await invoke(organizationSecretWrite, context(owner, organizations), {
      useCase: "chat",
      provider: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      modelName: "llama-3.3-70b-versatile",
      key: "sk-live-4f8a9c5678",
    });

    expect(result).toMatchObject({ ok: true, mask: "••••5678" });
    expect(organizations.saved).toHaveLength(1);
    const saved = organizations.saved[0];
    if (saved === undefined) throw new Error("expected the write to save");
    expect(saved.organizationId).toBe("org-1");
    expect(saved.useCase).toBe("chat");
    expect(saved.provider).toBe("groq");
    expect(saved.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(saved.modelName).toBe("llama-3.3-70b-versatile");
    expect(saved.keyMask).toBe("••••5678");
    expect(saved.keyCiphertext.startsWith("v1:")).toBe(true);
    expect(open(saved.keyCiphertext, { kek: KEK, organizationId: "org-1" })).toBe(
      "sk-live-4f8a9c5678",
    );
    expect(saved.updatedByUserId).toBe("user-1");
    expect(saved.updatedAt).toBeInstanceOf(Date);
  });

  it("saves a title secret for every supported provider", async () => {
    for (const provider of ["openai", "openrouter", "groq", "gemini"] satisfies ModelProvider[]) {
      const organizations = gateway("owner");

      const result = await invoke(organizationSecretWrite, context(owner, organizations), {
        useCase: "title",
        provider,
        baseUrl: "https://provider.example/v1",
        modelName: "title-model",
        key: `sk-${provider}-1234`,
      });

      expect(result).toMatchObject({ ok: true, mask: "••••1234" });
      const saved = organizations.saved[0];
      if (saved === undefined) throw new Error("expected the write to save");
      expect(saved.useCase).toBe("title");
      expect(saved.provider).toBe(provider);
    }
  });

  it("lets an admin save the secrets", async () => {
    const organizations = gateway("admin");

    const result = await invoke(organizationSecretWrite, context(admin, organizations), {
      useCase: "chat",
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "sk-admin-key-9999",
    });

    expect(result).toMatchObject({ ok: true, mask: "••••9999" });
    expect(organizations.saved).toHaveLength(1);
  });

  it("refuses a member and saves nothing", async () => {
    const organizations = gateway("member");

    const result = await invoke(organizationSecretWrite, context(member, organizations), {
      useCase: "chat",
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "sk-member-key-1234",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(organizations.saved).toEqual([]);
  });

  it("refuses a save without the master key with an actionable message and writes nothing", async () => {
    delete process.env.MODEL_KEY_KEK;
    const organizations = gateway("owner");

    const result = await invoke(organizationSecretWrite, context(owner, organizations), {
      useCase: "chat",
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "sk-live-0000",
    });

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
    if (result.ok) throw new Error("expected the save to be refused");
    expect(result.error).toContain("MODEL_KEY_KEK");
    expect(organizations.saved).toEqual([]);
  });

  it("keeps the stored key and mask for that use case when the key field is empty", async () => {
    const organizations = gateway("owner", [chatSecret, titleSecret]);

    const result = await invoke(organizationSecretWrite, context(owner, organizations), {
      useCase: "chat",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      modelName: "gpt-4.1-mini",
      key: "",
    });

    expect(result).toMatchObject({ ok: true, mask: "••••1234" });
    const saved = organizations.saved[0];
    if (saved === undefined) throw new Error("expected the write to save");
    expect(saved.keyCiphertext).toBe(chatSecret.keyCiphertext);
    expect(saved.keyMask).toBe(chatSecret.keyMask);
  });

  it("keeps the stored key when the mask is posted back as the key", async () => {
    const organizations = gateway("owner", [titleSecret]);

    const result = await invoke(organizationSecretWrite, context(owner, organizations), {
      useCase: "title",
      provider: "gemini",
      baseUrl: null,
      modelName: "gemini-2.5-flash",
      key: titleSecret.keyMask,
    });

    expect(result).toMatchObject({ ok: true, mask: "••••5678" });
    const saved = organizations.saved[0];
    if (saved === undefined) throw new Error("expected the write to save");
    expect(saved.keyCiphertext).toBe(titleSecret.keyCiphertext);
    expect(saved.keyMask).toBe(titleSecret.keyMask);
    expect(saved.modelName).toBe("gemini-2.5-flash");
  });

  it("refuses an empty key when that use case has no stored key yet", async () => {
    const organizations = gateway("owner", [chatSecret]);

    const result = await invoke(organizationSecretWrite, context(owner, organizations), {
      useCase: "title",
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(organizations.saved).toEqual([]);
  });

  it("answers the agent instead of writing", async () => {
    const organizations = gateway("owner");
    const input = {
      useCase: "chat" as const,
      provider: "openai" as const,
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "sk-live-0000",
    };

    const authorization = await organizationSecretWrite.call.authorize(
      context(agent, organizations),
      input,
    );
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);

    const result = await invoke(organizationSecretWrite, context(agent, organizations), input);

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["organization.secret.write"]);
    expect(organizations.saved).toEqual([]);
  });

  it("publishes the change to the organization", () => {
    expect(organizationSecretWrite.changes?.({ mask: "••••1234" })).toEqual([
      { key: "organization", scope: "organization" },
    ]);
  });
});
