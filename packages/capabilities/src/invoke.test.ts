import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "./testing";

import { defineCapability, invoke, success } from "./index";
import type { CapabilityContext } from "./index";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };

const context = (actor: Actor = person): CapabilityContext => {
  const workspaces = { ...unusedWorkspaces };
  return {
    actor,
    workspaces,
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing: unusedBilling,
  };
};

const readLength = defineCapability({
  name: "test.read-length",
  description: "Reads the length of a string it was authorized for.",
  effect: "read",
  input: z.object({ value: z.string() }),
  output: z.object({ length: z.number() }),
  authorize: (_ctx, input) => ({ value: input.value }),
  run: (_ctx, _input, resource) => success({ length: resource.value.length }),
});

describe("invoke", () => {
  it("runs the authorize step once and hands its row to the handler", async () => {
    const result = await invoke(readLength, context(), { value: "hello" });

    expect(result).toEqual({ ok: true, length: 5 });
  });

  it("runs an untreated capability for either actor", async () => {
    const agent: Actor = {
      type: "agent",
      runId: "run-1",
      accountId: "account-1",
      requestedByUserId: "user-1",
    };

    await expect(invoke(readLength, context(agent), { value: "hello" })).resolves.toEqual({
      ok: true,
      length: 5,
    });
  });

  it("returns invalid input as a value instead of throwing", async () => {
    const result = await invoke(readLength, context(), { value: 42 });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("renders a null authorization as not found", async () => {
    let ran = false;
    const gated = defineCapability({
      name: "test.gated",
      description: "Only runs when its row is found.",
      effect: "read",
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      authorize: () => null,
      run: () => {
        ran = true;
        return success({ ok: true });
      },
    });

    const result = await invoke(gated, context(), {});

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(ran).toBe(false);
  });

  it("answers an agent caller with a guidance record instead of acting", async () => {
    let ran = false;
    const accountOwned = defineCapability({
      name: "test.account-owned",
      description: "An account-level action the agent may not take.",
      effect: "write",
      guidance: {
        family: "billing",
        route: "/dashboard/billing",
        action: "Open Billing",
        steps: [
          {
            page: "Settings → Billing",
            control: "Manage card and cancellation",
            outcome: "opens the provider's portal.",
          },
        ],
      },
      input: z.object({}),
      output: z.object({ acted: z.boolean() }),
      run: () => {
        ran = true;
        return success({ acted: true });
      },
    });

    const result = await invoke(
      accountOwned,
      context({
        type: "agent",
        runId: "run-1",
        accountId: "account-1",
        requestedByUserId: "user-1",
      }),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered with guidance");
    expect(result.hint).toContain("Settings → Billing");
    expect(ran).toBe(false);
  });

  it("answers the agent with the recorded reason when the capability is human-only", async () => {
    let ran = false;
    const workspaceCreate = defineCapability({
      name: "test.browser-only",
      description: "A handshake only the browser can make.",
      effect: "read",
      humanOnly: { reason: "doc-connection" },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      run: () => {
        ran = true;
        return success({ ok: true });
      },
    });

    const result = await invoke(
      workspaceCreate,
      context({
        type: "agent",
        runId: "run-1",
        accountId: "account-1",
        requestedByUserId: "user-1",
      }),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be refused");
    expect(result.hint).toContain("socket");
    expect(ran).toBe(false);
  });
});

const writer = defineCapability({
  name: "test.write",
  description: "Writes and declares the datasets the write changed.",
  effect: "write",
  input: z.object({}),
  output: z.object({ saved: z.boolean() }),
  run: () => success({ saved: true }),
  changes: () => [
    { key: "workspaces", scope: "account" },
    { key: "organization", scope: "person" },
    { key: "workspaces", scope: "account" },
  ],
});

describe("invoke and the changes a call declared", () => {
  it("publishes exactly the declared keys once, after the handler, tagged with the caller", async () => {
    const published: unknown[] = [];

    const result = await invoke(
      writer,
      { ...context(), publishChanges: (batches) => published.push(batches) },
      {},
    );

    expect(result).toEqual({ ok: true, saved: true });
    expect(published).toEqual([
      [
        { topic: "app:org:account-1", keys: ["workspaces"] },
        { topic: "app:user:user-1", keys: ["organization"] },
      ],
    ]);
  });

  it("publishes nothing when the handler refused", async () => {
    const refusing = defineCapability({
      name: "test.refusing-write",
      description: "Declares a change but answers a refusal.",
      effect: "write",
      input: z.object({}),
      output: z.object({ saved: z.boolean() }),
      run: () => ({ ok: false, code: "forbidden", error: "Not this time." }) as const,
      changes: () => [{ key: "workspaces", scope: "account" }],
    });
    const publishChanges = vi.fn();

    const result = await invoke(refusing, { ...context(), publishChanges }, {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(publishChanges).not.toHaveBeenCalled();
  });

  it("publishes nothing from a read, even when it names a dataset", async () => {
    const read = defineCapability({
      name: "test.read-with-keys",
      description: "A read that names a dataset anyway.",
      effect: "read",
      input: z.object({}),
      output: z.object({ saved: z.boolean() }),
      run: () => success({ saved: false }),
      changes: () => [{ key: "workspaces", scope: "account" }],
    });
    const publishChanges = vi.fn();

    await invoke(read, { ...context(), publishChanges }, {});

    expect(publishChanges).not.toHaveBeenCalled();
  });

  it("does not fail a committed write when the publisher throws", async () => {
    const result = await invoke(
      writer,
      {
        ...context(),
        publishChanges: () => {
          throw new Error("the scheduler refused the context");
        },
      },
      {},
    );

    expect(result).toEqual({ ok: true, saved: true });
  });

  it("runs without a publisher, as a seed script or a test harness does", async () => {
    await expect(invoke(writer, context(), {})).resolves.toEqual({ ok: true, saved: true });
  });
});
