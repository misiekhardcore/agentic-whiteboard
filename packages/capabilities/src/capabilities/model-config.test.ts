import type { Actor } from "@v2/contracts";
import { open } from "@v2/secrets";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { CapabilityContext, ModelConfigRecord, OrganizationGateway } from "../context";
import {
  invoke,
  isPreparedCall,
  organizationModelConfigRead,
  organizationModelConfigWrite,
} from "../index";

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

const existingRecord: ModelConfigRecord = {
  organizationId: "org-1",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  modelName: "gpt-4.1-mini",
  keyCiphertext: "v1:existing-ciphertext",
  keyMask: "••••1234",
  updatedByUserId: "user-1",
  updatedAt: SAVED_AT,
  lastFailureReason: "model-unauthorized: invalid api key",
  lastFailedAt: FAILED_AT,
};

type TestGateway = OrganizationGateway & {
  saved: ModelConfigRecord[];
};

function gateway(
  role: "owner" | "admin" | "member",
  record: ModelConfigRecord | null = null,
): TestGateway {
  const saved: ModelConfigRecord[] = [];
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
    modelConfig: () => Promise.resolve(record),
    saveModelConfig: (next) => {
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

describe("organization.modelConfig.read", () => {
  it("returns an unconfigured view when the organization has no row", async () => {
    const result = await invoke(organizationModelConfigRead, context(owner, gateway("owner")), {});

    expect(result).toMatchObject({
      ok: true,
      view: {
        mask: "",
        provider: "openai",
        baseUrl: null,
        modelName: "",
        configured: false,
        lastFailureReason: null,
        lastFailedAt: null,
      },
    });
  });

  it("returns the safe view with the mask and last failure but no key or ciphertext", async () => {
    for (const actor of [owner, admin, member]) {
      const result = await invoke(
        organizationModelConfigRead,
        context(actor, gateway("owner", existingRecord)),
        {},
      );

      expect(result).toMatchObject({
        ok: true,
        view: {
          mask: "••••1234",
          provider: "openai",
          baseUrl: "https://api.openai.com/v1",
          modelName: "gpt-4.1-mini",
          configured: true,
          lastFailureReason: "model-unauthorized: invalid api key",
          lastFailedAt: FAILED_AT.toISOString(),
        },
      });
      if (!result.ok) throw new Error("expected the read to succeed");
      expect(result.view).not.toHaveProperty("key");
      expect(result.view).not.toHaveProperty("keyCiphertext");
      expect(JSON.stringify(result)).not.toContain(existingRecord.keyCiphertext);
    }
  });
});

describe("organization.modelConfig.write", () => {
  it("seals the key, stores the last four characters and records who saved it", async () => {
    const organizations = gateway("owner");

    const result = await invoke(organizationModelConfigWrite, context(owner, organizations), {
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

  it("lets an admin save the settings", async () => {
    const organizations = gateway("admin");

    const result = await invoke(organizationModelConfigWrite, context(admin, organizations), {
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

    const result = await invoke(organizationModelConfigWrite, context(member, organizations), {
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

    const result = await invoke(organizationModelConfigWrite, context(owner, organizations), {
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

  it("keeps the stored key and mask when the key field is empty", async () => {
    const organizations = gateway("owner", existingRecord);

    const result = await invoke(organizationModelConfigWrite, context(owner, organizations), {
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      modelName: "gpt-4.1-mini",
      key: "",
    });

    expect(result).toMatchObject({ ok: true, mask: "••••1234" });
    const saved = organizations.saved[0];
    if (saved === undefined) throw new Error("expected the write to save");
    expect(saved.keyCiphertext).toBe(existingRecord.keyCiphertext);
    expect(saved.keyMask).toBe(existingRecord.keyMask);
  });

  it("keeps the stored key when the mask is posted back as the key", async () => {
    const organizations = gateway("owner", existingRecord);

    const result = await invoke(organizationModelConfigWrite, context(owner, organizations), {
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1",
      key: existingRecord.keyMask,
    });

    expect(result).toMatchObject({ ok: true, mask: "••••1234" });
    const saved = organizations.saved[0];
    if (saved === undefined) throw new Error("expected the write to save");
    expect(saved.keyCiphertext).toBe(existingRecord.keyCiphertext);
    expect(saved.keyMask).toBe(existingRecord.keyMask);
  });

  it("refuses an empty key when no key has been stored yet", async () => {
    const organizations = gateway("owner");

    const result = await invoke(organizationModelConfigWrite, context(owner, organizations), {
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
      provider: "openai",
      baseUrl: null,
      modelName: "gpt-4.1-mini",
      key: "sk-live-0000",
    };

    const authorization = await organizationModelConfigWrite.call.authorize(
      context(agent, organizations),
      input,
    );
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);

    const result = await invoke(organizationModelConfigWrite, context(agent, organizations), input);

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["organization.modelConfig.write"]);
    expect(organizations.saved).toEqual([]);
  });

  it("publishes the change to the organization", () => {
    expect(organizationModelConfigWrite.changes?.({ mask: "••••1234" })).toEqual([
      { key: "organization", scope: "organization" },
    ]);
  });
});
