import type { Actor } from "@v2/contracts";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { absentPorts } from "./absent-ports";

import { defineCapability, invoke, isPreparedCall, success } from "./index";
import type { CapabilityContext } from "./index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};

const context = (actor: Actor = person): CapabilityContext => ({
  actor,
  ...absentPorts,
});

const readLength = defineCapability({
  name: "test.read-length",
  description: "Reads the length of a string it was authorized for.",
  input: z.object({ value: z.string() }),
  authorize: (_ctx, input) => ({ value: input.value }),
  run: (_ctx, _input, resource) => success({ length: resource.value.length }),
});

describe("invoke", () => {
  it("runs the authorize step once and hands its row to the handler", async () => {
    const result = await invoke(readLength, context(), { value: "hello" });

    expect(result).toEqual({ ok: true, length: 5 });
  });

  it("runs a capability for either actor", async () => {
    const agent: Actor = {
      memberId: "member-1",
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      requestedByUserId: "user-1",
    };

    await expect(invoke(readLength, context(agent), { value: "hello" })).resolves.toEqual({
      ok: true,
      length: 5,
    });
  });

  it("returns invalid input as a value from authorize instead of a missing row", async () => {
    const authorization = await readLength.call.authorize(context(), { value: 42 });

    expect(authorization).toMatchObject({ ok: false, code: "invalid-input" });
    if (isPreparedCall(authorization)) throw new Error("expected a refusal");
    expect(authorization.fieldErrors).toHaveProperty("value");
  });

  it("returns invalid input as a value instead of throwing", async () => {
    const result = await invoke(readLength, context(), { value: 42 });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("renders a refused authorization as not found, and never runs the handler", async () => {
    let ran = false;
    const gated = defineCapability({
      name: "test.gated",
      description: "Only runs when its row is found.",
      input: z.object({}),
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

  it("runs a prepared call without authorizing it a second time", async () => {
    const authorize = vi.fn(readLength.authorize);
    const once = defineCapability({
      name: "test.authorized-once",
      description: "Counts its authorization.",
      input: z.object({ value: z.string() }),
      authorize,
      run: (_ctx, _input, resource) => success({ value: resource.value }),
    });

    const authorization = await once.call.authorize(context(), { value: "hello" });
    expect(isPreparedCall(authorization)).toBe(true);
    if (!isPreparedCall(authorization)) throw new Error("expected a prepared call");
    expect(authorization.args).toEqual({ value: "hello" });
    expect(authorization.row).toEqual({ value: "hello" });

    const result = await once.call.invoke(context(), authorization);

    expect(result).toEqual({ ok: true, value: "hello" });
    expect(authorize).toHaveBeenCalledTimes(1);
  });

  it("hands the handler the caller's context, and fills a port the caller left out", async () => {
    let received: CapabilityContext | undefined;
    const inspecting = defineCapability({
      name: "test.context",
      description: "Keeps the context it received.",
      input: z.object({}),
      run: (context) => {
        received = context;
        return success({});
      },
    });

    const partial = { actor: person, workspaces: absentPorts.workspaces };
    await invoke(inspecting, partial, {});

    expect(received?.actor).toEqual(person);
    expect(received?.workspaces).toBe(absentPorts.workspaces);
    expect(() => received?.organizations?.facts("user-1")).toThrow(
      "A port this caller did not provide was touched.",
    );
  });

  it("fills a port the caller set to undefined", async () => {
    let received: CapabilityContext | undefined;
    const inspecting = defineCapability({
      name: "test.context-undefined",
      description: "Keeps the context it received.",
      input: z.object({}),
      run: (context) => {
        received = context;
        return success({});
      },
    });

    await invoke(inspecting, { actor: person, workspaces: undefined }, {});

    expect(received?.workspaces).toBe(absentPorts.workspaces);
    expect(() => received?.workspaces?.findById("workspace-1")).toThrow(
      "A port this caller did not provide was touched.",
    );
  });
});

const writer = defineCapability({
  name: "test.write",
  description: "Writes and declares the datasets the write changed.",
  input: z.object({}),
  run: () => success({ saved: true }),
  changes: () => [
    { key: "workspaces", scope: "organization" },
    { key: "organization", scope: "person" },
    { key: "workspaces", scope: "organization" },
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
        { topic: "app:org:org-1", keys: ["workspaces"] },
        { topic: "app:user:user-1", keys: ["organization"] },
      ],
    ]);
  });

  it("publishes nothing when the handler refused", async () => {
    const refusing = defineCapability({
      name: "test.refusing-write",
      description: "Declares a change but answers a refusal.",
      input: z.object({}),
      run: () => ({ ok: false, code: "forbidden", error: "Not this time." }) as const,
      changes: () => [{ key: "workspaces", scope: "organization" }],
    });
    const publishChanges = vi.fn();

    const result = await invoke(refusing, { ...context(), publishChanges }, {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(publishChanges).not.toHaveBeenCalled();
  });

  it("records a throwing publisher once and keeps the committed write", async () => {
    const failure = new Error("the scheduler refused the context");
    const records: unknown[][] = [];
    const log = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      records.push(args);
    });

    try {
      const result = await invoke(
        writer,
        {
          ...context(),
          publishChanges: () => {
            throw failure;
          },
        },
        {},
      );

      expect(result).toEqual({ ok: true, saved: true });
      expect(log).toHaveBeenCalledTimes(1);
      const [message, ...rest] = records[0] ?? [];
      expect(String(message)).toMatch(/^\[changes\]/);
      expect([message, ...rest]).toContain(failure);
      expect(JSON.stringify(records)).not.toContain("app:org:org-1");
    } finally {
      log.mockRestore();
    }
  });

  it("runs without a publisher, as a seed script or a test harness does", async () => {
    await expect(invoke(writer, context(), {})).resolves.toEqual({ ok: true, saved: true });
  });
});
