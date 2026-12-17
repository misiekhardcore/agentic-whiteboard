import type { Actor, MediaStoragePort } from "@v2/contracts";
import { createInMemoryMediaStorage } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type {
  CapabilityContext,
  MediaRow,
  MediaRowStore,
  PersonGateway,
  PersonProfile,
  Preferences,
} from "../context";
import {
  organizationList,
  invoke,
  isPreparedCall,
  passwordChange,
  preferencesUpdate,
  profileRead,
  profileUpdate,
  sessionRevokeAll,
} from "../index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "user-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-1",
};

const adaPreferences: Preferences = {
  theme: "system",
  timeZone: "UTC",
  readAloud: false,
  readAloudVoice: "",
};

const ada: PersonProfile = {
  userId: "user-1",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: true,
  image: null,
  preferences: adaPreferences,
  hasPassword: true,
};

function people(overrides: Partial<PersonGateway> = {}): PersonGateway {
  return {
    profile: () => Promise.resolve(ada),
    updateProfile: () => Promise.resolve(),
    updatePreferences: () => Promise.resolve(),
    changePassword: () => Promise.resolve("changed"),
    revokeSessions: () => Promise.resolve(),
    organizations: () =>
      Promise.resolve([
        {
          organization: { id: "user-1", name: "Ada", personal: true },
          member: { role: null },
        },
        {
          organization: { id: "org-1", name: "Orbit", personal: false },
          member: { role: "admin" },
        },
      ]),
    ...overrides,
  };
}

type Images = {
  media: MediaStoragePort;
  mediaRows: MediaRowStore & { all(): MediaRow[] };
};

function images(): Images {
  const rows = new Map<string, MediaRow>();

  return {
    media: createInMemoryMediaStorage(),
    mediaRows: {
      findById: (id) => Promise.resolve(rows.get(id) ?? null),
      insert: (row) => {
        rows.set(row.id, row);
        return Promise.resolve();
      },
      remove: (id) => {
        rows.delete(id);
        return Promise.resolve();
      },
      all: () => [...rows.values()],
    },
  };
}

function context(actor: Actor, gateway: PersonGateway): CapabilityContext {
  return { actor, people: gateway, ...images() };
}

const png = (bytes = 8): ArrayBuffer => new Uint8Array(bytes).buffer;

describe("profile.read", () => {
  it("returns the person's own profile row", async () => {
    const result = await invoke(profileRead, context(person, people()), {});

    expect(result).toEqual({ ok: true, profile: ada });
  });

  it("says a person who signed in with a provider has no password", async () => {
    const providerSignUp: PersonProfile = { ...ada, hasPassword: false };

    const result = await invoke(
      profileRead,
      context(person, people({ profile: () => Promise.resolve(providerSignUp) })),
      {},
    );

    expect(result).toEqual({ ok: true, profile: providerSignUp });
  });

  it("answers the agent with the settings answer instead of a profile", async () => {
    const result = await invoke(profileRead, context(agent, people()), {});

    const authorization = await profileRead.call.authorize(context(agent, people()), {});
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["profile.read"]);
  });
});

describe("profile.update", () => {
  it("stores the trimmed name and the uploaded picture in the media storage", async () => {
    const updateProfile = vi.fn<
      (input: { userId: string; name?: string; image?: string | null }) => Promise<void>
    >(() => Promise.resolve());
    const stored = images();

    const result = await invoke(
      profileUpdate,
      { ...context(person, people({ updateProfile })), ...stored },
      { name: "  Dana  ", image: { contentType: "image/png", bytes: png() } },
    );

    expect(result).toMatchObject({ ok: true, name: "Dana" });
    expect(updateProfile).toHaveBeenCalledTimes(1);
    const input = updateProfile.mock.calls[0]?.[0];
    expect(input).toMatchObject({ userId: "user-1", name: "Dana" });
    expect(input?.image).toMatch(/^\/api\/media\/[0-9a-f-]{36}$/);
    expect(stored.mediaRows.all()).toMatchObject([
      { organizationId: "user-1", uploadedByUserId: "user-1", contentType: "image/png" },
    ]);
  });

  it("clears the picture when the person removes it", async () => {
    const updateProfile = vi.fn(() => Promise.resolve());

    const result = await invoke(profileUpdate, context(person, people({ updateProfile })), {
      image: null,
    });

    expect(result).toMatchObject({ ok: true });
    expect(updateProfile).toHaveBeenCalledWith({ userId: "user-1", image: null });
  });

  it("refuses an empty name and writes nothing", async () => {
    const updateProfile = vi.fn(() => Promise.resolve());

    const result = await invoke(profileUpdate, context(person, people({ updateProfile })), {
      name: "   ",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    if (result.ok) throw new Error("expected the name to be refused");
    expect(result.fieldErrors?.name).toBeTypeOf("string");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("refuses a picture that is not on the list of image types", async () => {
    const updateProfile = vi.fn(() => Promise.resolve());

    const result = await invoke(profileUpdate, context(person, people({ updateProfile })), {
      image: { contentType: "text/plain", bytes: png() },
    });

    expect(result).toMatchObject({ ok: false, code: "unsupported-type" });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("refuses a picture larger than half a megabyte", async () => {
    const updateProfile = vi.fn(() => Promise.resolve());

    const result = await invoke(profileUpdate, context(person, people({ updateProfile })), {
      image: { contentType: "image/png", bytes: png(512 * 1024 + 1) },
    });

    expect(result).toMatchObject({ ok: false, code: "too-large" });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("answers the agent with the settings answer and writes nothing", async () => {
    const updateProfile = vi.fn(() => Promise.resolve());
    const ctx = context(agent, people({ updateProfile }));
    const input = { name: "Dana" };

    const authorization = await profileUpdate.call.authorize(ctx, input);
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);

    const result = await invoke(profileUpdate, ctx, input);

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["profile.update"]);
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("publishes the change to the person", () => {
    expect(profileUpdate.changes?.({ name: "Dana", image: null })).toEqual([
      { key: "profile", scope: "person" },
    ]);
  });
});

describe("preferences.update", () => {
  it("refuses an empty change and writes nothing", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());

    const result = await invoke(
      preferencesUpdate,
      context(person, people({ updatePreferences })),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it("stores theme, time zone, read aloud and voice together with one update", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());

    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      theme: "dark",
      timeZone: "Europe/Warsaw",
      readAloud: true,
      readAloudVoice: "Daniel",
    });

    expect(result).toMatchObject({
      ok: true,
      theme: "dark",
      timeZone: "Europe/Warsaw",
      readAloud: true,
      readAloudVoice: "Daniel",
    });
    expect(updatePreferences).toHaveBeenCalledTimes(1);
    expect(updatePreferences).toHaveBeenCalledWith({
      userId: "user-1",
      preferences: {
        theme: "dark",
        timeZone: "Europe/Warsaw",
        readAloud: true,
        readAloudVoice: "Daniel",
      },
    });
  });

  it("keeps the stored preferences beside the chosen theme and time zone", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());

    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      theme: "dark",
      timeZone: "Europe/Warsaw",
    });

    expect(result).toMatchObject({ ok: true, theme: "dark", timeZone: "Europe/Warsaw" });
    expect(updatePreferences).toHaveBeenCalledWith({
      userId: "user-1",
      preferences: { theme: "dark", timeZone: "Europe/Warsaw" },
    });
  });

  it("refuses a theme outside light, dark and system", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());

    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      theme: "sepia",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it("refuses a time zone the browser does not know", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());

    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      timeZone: "Mars/Olympus",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    if (result.ok) throw new Error("expected the time zone to be refused");
    expect(result.fieldErrors?.timeZone).toBeTypeOf("string");
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it("turns read aloud on and returns the accepted choice", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());
    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      readAloud: true,
    });

    expect(result).toMatchObject({ ok: true, readAloud: true });
    expect(updatePreferences).toHaveBeenCalledWith({
      userId: "user-1",
      preferences: { readAloud: true },
    });
  });

  it("stores the chosen voice by its trimmed name and returns it", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());
    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      readAloudVoice: "  Daniel  ",
    });

    expect(result).toMatchObject({ ok: true, readAloudVoice: "Daniel" });
    expect(updatePreferences).toHaveBeenCalledWith({
      userId: "user-1",
      preferences: { readAloudVoice: "Daniel" },
    });
  });

  it("clears the voice back to the browser default", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());
    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      readAloudVoice: "",
    });

    expect(result).toMatchObject({ ok: true, readAloudVoice: "" });
    expect(updatePreferences).toHaveBeenCalledWith({
      userId: "user-1",
      preferences: { readAloudVoice: "" },
    });
  });

  it("refuses a voice name longer than the limit", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());
    const result = await invoke(preferencesUpdate, context(person, people({ updatePreferences })), {
      readAloudVoice: "v".repeat(121),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it("answers the agent with the settings answer and writes nothing", async () => {
    const updatePreferences = vi.fn(() => Promise.resolve());
    const result = await invoke(preferencesUpdate, context(agent, people({ updatePreferences })), {
      theme: "dark",
      readAloud: true,
      readAloudVoice: "Daniel",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["preferences.update"]);
    expect(updatePreferences).not.toHaveBeenCalled();
  });
});

describe("password.change", () => {
  it("changes the password and ends every other session", async () => {
    const changePassword = vi.fn(() => Promise.resolve("changed" as const));

    const result = await invoke(passwordChange, context(person, people({ changePassword })), {
      currentPassword: "old-password",
      newPassword: "new-password",
    });

    expect(result).toMatchObject({ ok: true, changed: true });
    expect(changePassword).toHaveBeenCalledWith({
      userId: "user-1",
      currentPassword: "old-password",
      newPassword: "new-password",
    });
  });

  it("refuses a wrong current password and names the field", async () => {
    const changePassword = vi.fn(() => Promise.resolve("wrong-password" as const));

    const result = await invoke(passwordChange, context(person, people({ changePassword })), {
      currentPassword: "wrong",
      newPassword: "new-password",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    if (result.ok) throw new Error("expected the change to be refused");
    expect(result.fieldErrors?.currentPassword).toBeTypeOf("string");
  });

  it("says a person who signs in with a provider has no password", async () => {
    const changePassword = vi.fn(() => Promise.resolve("no-password" as const));

    const result = await invoke(passwordChange, context(person, people({ changePassword })), {
      currentPassword: "old-password",
      newPassword: "new-password",
    });

    expect(result).toMatchObject({ ok: false, code: "conflict" });
    if (result.ok) throw new Error("expected the change to be refused");
    expect(result.error).toContain("You sign in with a provider");
  });

  it("answers the agent with the settings answer and writes nothing", async () => {
    const changePassword = vi.fn(() => Promise.resolve("changed" as const));

    const result = await invoke(passwordChange, context(agent, people({ changePassword })), {
      currentPassword: "old-password",
      newPassword: "new-password",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["password.change"]);
    expect(changePassword).not.toHaveBeenCalled();
  });
});

describe("session.revokeAll", () => {
  it("revokes every session of the person", async () => {
    const revokeSessions = vi.fn(() => Promise.resolve());

    const result = await invoke(sessionRevokeAll, context(person, people({ revokeSessions })), {});

    expect(result).toEqual({ ok: true, signedOut: true });
    expect(revokeSessions).toHaveBeenCalledWith("user-1");
  });

  it("answers the agent with the settings answer instead of revoking", async () => {
    const revokeSessions = vi.fn(() => Promise.resolve());

    const result = await invoke(sessionRevokeAll, context(agent, people({ revokeSessions })), {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["session.revokeAll"]);
    expect(revokeSessions).not.toHaveBeenCalled();
  });
});

describe("organization.list", () => {
  it("lists every organization the person belongs to with their role and marks the active one", async () => {
    const result = await invoke(organizationList, context(person, people()), {});

    expect(result).toEqual({
      ok: true,
      organizations: [
        {
          organization: { id: "user-1", name: "Ada", personal: true },
          member: { role: null },
          active: true,
        },
        {
          organization: { id: "org-1", name: "Orbit", personal: false },
          member: { role: "admin" },
          active: false,
        },
      ],
    });
  });

  it("answers the agent with the settings answer instead of listing organizations", async () => {
    const result = await invoke(organizationList, context(agent, people()), {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["organization.list"]);
  });
});
