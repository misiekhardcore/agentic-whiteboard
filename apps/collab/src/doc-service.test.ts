import { HocuspocusProvider } from "@hocuspocus/provider";
import { BLOCK_ID_PATTERN, mintRoomToken } from "@v2/contracts";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createBlockElement, DOC_BLOCKS_FIELD, projectDocContent } from "./doc-blocks";
import { createDocService } from "./doc-service";
import type { DocService } from "./doc-service";
import { memoryStores } from "./test-support/memory-stores";

const secret = "doc-secret";
const services: DocService[] = [];
const providers: HocuspocusProvider[] = [];

afterEach(async () => {
  for (const provider of providers.splice(0)) provider.destroy();
  for (const service of services.splice(0)) await service.destroy();
});

function serviceWith(
  stores: ReturnType<typeof memoryStores>,
  instanceId: string,
  options: {
    revisionDebounceMs?: number;
    debounceMs?: number;
    dispatcher?: { kick: () => void };
  } = {},
): DocService {
  const service = createDocService({
    snapshots: stores.snapshots,
    leaseStore: stores.leaseStore,
    secret,
    instanceId,
    debounceMs: options.debounceMs ?? 50,
    maxDebounceMs: options.debounceMs ?? 200,
    revisionDebounceMs: options.revisionDebounceMs ?? 25,
    renewMs: 60_000,
    dispatcher: options.dispatcher,
    log: () => undefined,
  });
  services.push(service);
  return service;
}

function token(roomId: string, options: { readOnly?: boolean } = {}): string {
  return mintRoomToken({
    audience: "doc",
    userId: "user-1",
    roomId,
    organizationId: "org-1",
    permission: options.readOnly === true ? "read" : "write",
    readOnly: options.readOnly === true,
    secret,
  });
}

function connect(
  port: number,
  roomId: string,
  options: { readOnly?: boolean; onClose?: () => void } = {},
) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `ws://127.0.0.1:${port}`,
    name: roomId,
    token: token(roomId, options),
    document,
    onClose: options.onClose,
  });
  providers.push(provider);

  return { document, provider };
}

type TextDelta = { insert?: unknown }[];

function textOf(document: Y.Doc): string {
  const delta = document.getText("body").toDelta() as TextDelta;

  return delta
    .map((operation) => (typeof operation.insert === "string" ? operation.insert : ""))
    .join("");
}

function textOfElement(element: Y.XmlElement): string {
  return element
    .toArray()
    .map((child) => {
      if (child instanceof Y.XmlText) return String(child.toString());
      if (child instanceof Y.XmlElement) return textOfElement(child);
      return "";
    })
    .join("");
}

function xmlOf(document: Y.Doc): string {
  return document
    .getXmlFragment(DOC_BLOCKS_FIELD)
    .toArray()
    .map((node) => {
      if (node instanceof Y.XmlText) return String(node.toString());
      if (node instanceof Y.XmlElement) return textOfElement(node);
      return "";
    })
    .join(" ");
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

async function revisionAt(base: string): Promise<number> {
  const response = await fetch(`${base}/snapshot/doc-1`, {
    headers: { authorization: `Bearer ${secret}` },
  });
  const body = (await response.json()) as { revision: number };
  return body.revision;
}

async function untilContent(base: string, text: string): Promise<void> {
  const deadline = Date.now() + 5_000;

  while (Date.now() < deadline) {
    const response = await fetch(`${base}/snapshot/doc-1`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    const body = (await response.json()) as { content: unknown };

    if (JSON.stringify(body.content).includes(text)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(`The server never received "${text}".`);
}

async function untilRevision(base: string, expected: number): Promise<void> {
  const deadline = Date.now() + 5_000;

  while (Date.now() < deadline) {
    if ((await revisionAt(base)) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(`The revision did not reach ${expected}; it is ${await revisionAt(base)}.`);
}

async function until(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  throw new Error("condition was not met in time");
}

function applyBody(idempotencyKey: string, ops: unknown[]): string {
  return JSON.stringify({
    actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
    idempotencyKey,
    ops,
  });
}

const appendBlock = (id: string, text: string) => ({
  kind: "append-block",
  payload: { block: { id, kind: "paragraph", level: null, text } },
});

describe("the document room owner", () => {
  it("syncs two sessions and restores the stored snapshot in a fresh one", async () => {
    const stores = memoryStores();
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);

    const first = connect(port, "doc-1");
    const second = connect(port, "doc-1");

    await until(() => first.provider.synced && second.provider.synced);

    first.document.getText("body").insert(0, "hello from the first tab");

    await until(() => textOf(second.document) === "hello from the first tab");
    expect(textOf(second.document)).toBe("hello from the first tab");

    first.provider.destroy();
    second.provider.destroy();
    first.document.destroy();
    second.document.destroy();

    await until(() => stores.state.has("doc-1"));

    const fresh = connect(port, "doc-1");
    await until(() => fresh.provider.synced);

    expect(textOf(fresh.document)).toBe("hello from the first tab");
  });

  it("assigns explicit block ids when an older snapshot loads", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-legacy");

    const legacy = new Y.Doc();
    const element = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();
    text.insert(0, "Existing text");
    element.insert(0, [text]);
    legacy.getXmlFragment(DOC_BLOCKS_FIELD).push([element]);
    stores.state.set("doc-legacy", Y.encodeStateAsUpdate(legacy));
    legacy.destroy();

    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;

    const response = await fetch(`${base}/snapshot/doc-legacy`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    const body = (await response.json()) as { content: { blocks: { id: string }[] } };
    const id = body.content.blocks[0]?.id;
    expect(id).toMatch(BLOCK_ID_PATTERN);

    const stored = await stores.snapshots.load("doc-legacy");
    if (stored.state === null) throw new Error("expected a migrated snapshot");
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, stored.state);
    expect(projectDocContent(reloaded).blocks[0]?.id).toBe(id);
    reloaded.destroy();
  });

  it("refuses a hand-crafted write from a read-only session", async () => {
    const stores = memoryStores();
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);

    const writer = connect(port, "doc-readonly");
    const reader = connect(port, "doc-readonly", { readOnly: true });

    await until(() => writer.provider.synced && reader.provider.synced);

    reader.document.getText("body").insert(0, "this must not land");

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(textOf(writer.document)).toBe("");

    reader.provider.destroy();
    reader.document.destroy();

    const fresh = connect(port, "doc-readonly");
    await until(() => fresh.provider.synced);
    expect(textOf(fresh.document)).toBe("");
  });

  it("serves health, guards its service doors and revokes a live session", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const authorization = { authorization: `Bearer ${secret}` };

    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({ ok: true, service: "doc" });

    expect((await fetch(`${base}/snapshot/doc-1`)).status).toBe(401);
    expect((await fetch(`${base}/save/doc-1`, { method: "POST" })).status).toBe(401);
    expect((await fetch(`${base}/revoke/doc-1`, { method: "POST" })).status).toBe(401);

    const snapshot = await fetch(`${base}/snapshot/doc-1`, { headers: authorization });
    expect(snapshot.status).toBe(200);
    await expect(snapshot.json()).resolves.toMatchObject({
      roomId: "doc-1",
      revision: 0,
      content: { blocks: [] },
    });

    let closed = false;
    const client = connect(port, "doc-1", { onClose: () => (closed = true) });
    await until(() => client.provider.synced);

    const revoke = await fetch(`${base}/revoke/doc-1`, {
      method: "POST",
      headers: authorization,
    });
    expect(revoke.status).toBe(204);

    await until(() => closed);
  });

  it("applies a server write to every open editor once per request key", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };

    const first = connect(port, "doc-1");
    const second = connect(port, "doc-1");
    await until(() => first.provider.synced && second.provider.synced);

    const browserAttempt = await fetch(`${base}/apply/doc-1`, {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: applyBody("op-browser", [appendBlock("block-browser", "Must not land")]),
    });
    expect(browserAttempt.status).toBe(401);

    const body = applyBody("op-1", [appendBlock("block-2", "Inserted from the server")]);
    const applied = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(applied.status).toBe(200);
    await expect(applied.json()).resolves.toMatchObject({ applied: 1, revision: 1 });

    await until(
      () =>
        xmlOf(first.document).includes("Inserted from the server") &&
        xmlOf(second.document).includes("Inserted from the server"),
    );

    const replay = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ applied: 0, revision: 1 });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(occurrences(xmlOf(second.document), "Inserted from the server")).toBe(1);
  });

  it("names a block that arrived without an id before it reads or applies", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };

    const writer = connect(port, "doc-1");
    const reader = connect(port, "doc-1");
    await until(() => writer.provider.synced && reader.provider.synced);

    const untitled = new Y.XmlElement("paragraph");
    const typed = new Y.XmlText();
    typed.insert(0, "Typed before the id");
    untitled.insert(0, [typed]);
    writer.document.getXmlFragment(DOC_BLOCKS_FIELD).push([untitled]);

    await until(() => xmlOf(reader.document).includes("Typed before the id"));

    const before = await fetch(`${base}/snapshot/doc-1`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(before.status).toBe(200);
    await expect(before.json()).resolves.toMatchObject({ content: { blocks: [] } });

    const body = applyBody("op-unnamed", [appendBlock("block-after", "Inserted after")]);
    const applied = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(applied.status).toBe(200);

    const after = await fetch(`${base}/snapshot/doc-1`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    const content = (await after.json()) as { content: { blocks: { id: string; text: string }[] } };

    expect(content.content.blocks.map((block) => block.text)).toEqual([
      "Typed before the id",
      "Inserted after",
    ]);
    expect(content.content.blocks[0]?.id).toMatch(BLOCK_ID_PATTERN);
  });

  it("applies neither operation when the second is invalid", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    const body = applyBody("op-invalid", [
      appendBlock("block-3", "Must not land"),
      {
        kind: "replace-block",
        payload: {
          blockId: "block-missing",
          block: { id: "block-missing", kind: "paragraph", level: null, text: "No target" },
        },
      },
    ]);

    const response = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid-input" });

    const snapshot = await fetch(`${base}/snapshot/doc-1`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    await expect(snapshot.json()).resolves.toMatchObject({
      revision: 0,
      content: { blocks: [] },
    });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(xmlOf(client.document)).not.toContain("Must not land");
    expect(stores.changes).toEqual([]);
    expect(stores.outbox).toEqual([]);
  });

  it("records one content row per actor beside the stored snapshot", async () => {
    const stores = memoryStores();
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    client.document
      .getXmlFragment(DOC_BLOCKS_FIELD)
      .push([
        createBlockElement({ id: "block-a", kind: "paragraph", level: null, text: "Typed" }, null),
      ]);

    await until(() => stores.changes.some((row) => row.kind === "DOC_EDITED"));
    const row = stores.changes.find((change) => change.kind === "DOC_EDITED");

    expect(row).toMatchObject({
      surface: "DOC",
      actorType: "PERSON",
      actorUserId: "user-1",
      organizationId: "org-1",
      workspaceId: "ws-1",
      targetSurfaceId: "doc-1",
      outcome: "SUCCEEDED",
      summary: { added: 1, modified: 0, removed: 0 },
    });
    expect(row?.summary?.ids).toContain("block-a");

    expect(stores.outbox).toHaveLength(1);
    expect(stores.outbox[0]).toMatchObject({
      surface: "DOC",
      topic: "app:org:org-1",
      keys: ["workspace:ws-1"],
      transactionId: row?.transactionId,
    });
    expect(stores.outbox[0]?.transactionId).toBeTruthy();
    expect(JSON.stringify(stores.outbox[0])).not.toContain("Typed");
  });

  it("kicks the dispatcher after the outbox row commits and publishes no content", async () => {
    const stores = memoryStores();
    const seen: number[] = [];
    const service = serviceWith(stores, "instance-a", {
      dispatcher: {
        kick: () => {
          seen.push(stores.outbox.length);
        },
      },
    });
    const port = await service.listen(0);

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    client.document
      .getXmlFragment(DOC_BLOCKS_FIELD)
      .push([
        createBlockElement(
          { id: "block-announce", kind: "paragraph", level: null, text: "Private text" },
          null,
        ),
      ]);

    await until(() => seen.length === 1);
    expect(seen).toEqual([1]);
    expect(JSON.stringify(stores.outbox)).not.toContain("Private text");
  });

  it("writes and announces nothing for a block inserted and removed before the debounce", async () => {
    const stores = memoryStores();
    const service = serviceWith(stores, "instance-a", { debounceMs: 100 });
    const port = await service.listen(0);

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    const fragment = client.document.getXmlFragment(DOC_BLOCKS_FIELD);
    fragment.push([
      createBlockElement(
        { id: "block-gone", kind: "paragraph", level: null, text: "Temporary" },
        null,
      ),
    ]);
    fragment.delete(0, 1);

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(stores.changes).toEqual([]);
    expect(stores.outbox).toEqual([]);
  });

  it("records an explicit save as its own kind before the debounce lands", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-saved");
    const service = serviceWith(stores, "instance-a", { debounceMs: 5_000 });
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;

    const client = connect(port, "doc-saved");
    await until(() => client.provider.synced);

    client.document
      .getXmlFragment(DOC_BLOCKS_FIELD)
      .push([
        createBlockElement(
          { id: "block-save", kind: "paragraph", level: null, text: "Saved" },
          null,
        ),
      ]);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const response = await fetch(`${base}/save/doc-saved`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });

    expect(response.status).toBe(200);
    await until(() => stores.changes.some((row) => row.kind === "DOC_SAVED"));
    const row = stores.changes.find((change) => change.kind === "DOC_SAVED");
    expect(row).toMatchObject({ actorUserId: "user-1", targetSurfaceId: "doc-saved" });
    expect(row?.summary?.ids).toContain("block-save");
    expect(stores.outbox).toHaveLength(1);
    expect(stores.outbox[0]).toMatchObject({
      surface: "DOC",
      topic: "app:org:org-1",
      keys: ["workspace:ws-1"],
      transactionId: row?.transactionId,
    });
  });

  it("records an agent's applied change with its run and the asking person", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };

    const body = JSON.stringify({
      actor: {
        memberId: "member-1",
        type: "agent",
        runId: "run-1",
        organizationId: "org-1",
        requestedByUserId: "user-1",
      },
      idempotencyKey: "op-agent",
      ops: [appendBlock("block-agent", "From the run")],
    });

    const response = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(response.status).toBe(200);

    expect(stores.changes).toHaveLength(1);
    expect(stores.changes[0]).toMatchObject({
      surface: "DOC",
      kind: "DOC_EDITED",
      actorType: "AGENT",
      actorUserId: null,
      requestedByUserId: "user-1",
      runId: "run-1",
      workspaceId: "ws-1",
      transactionId: "op-agent",
    });
    expect(stores.changes[0]?.summary?.ids).toEqual(["block-agent"]);
  });

  it("records an agent apply once per request key and announces nothing on replay", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };
    const body = JSON.stringify({
      actor: {
        memberId: "member-1",
        type: "agent",
        runId: "run-1",
        organizationId: "org-1",
        requestedByUserId: "user-1",
      },
      idempotencyKey: "op-once",
      ops: [appendBlock("block-once", "Once")],
    });

    const first = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(first.status).toBe(200);
    expect(stores.outbox).toHaveLength(1);
    expect(stores.outbox[0]).toMatchObject({
      surface: "DOC",
      transactionId: "op-once",
      topic: "app:org:org-1",
      keys: ["workspace:ws-1"],
    });

    const replay = await fetch(`${base}/apply/doc-1`, { method: "POST", headers, body });
    expect(replay.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(stores.changes).toHaveLength(1);
    expect(stores.outbox).toHaveLength(1);
  });

  it("announces a personal workspace change on the person's topic", async () => {
    const stores = memoryStores();
    stores.targets.set("doc-personal", {
      workspaceId: "ws-personal",
      organizationId: "user-1",
    });
    await stores.snapshots.ensure("doc-personal");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };
    const body = JSON.stringify({
      actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "user-1" },
      idempotencyKey: "op-personal",
      ops: [appendBlock("block-personal", "Personal")],
    });

    const response = await fetch(`http://127.0.0.1:${port}/apply/doc-personal`, {
      method: "POST",
      headers,
      body,
    });
    expect(response.status).toBe(200);

    expect(stores.outbox).toHaveLength(1);
    expect(stores.outbox[0]).toMatchObject({
      topic: "app:user:user-1",
      keys: ["workspace:ws-personal"],
      transactionId: "op-personal",
    });
  });

  it("records the proposal and the approving person of an applied change", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const headers = {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    };

    const body = JSON.stringify({
      actor: {
        memberId: "member-1",
        type: "agent",
        runId: "run-1",
        organizationId: "org-1",
        requestedByUserId: "user-1",
      },
      idempotencyKey: "op-approved",
      proposalId: "proposal-1",
      approvedByUserId: "user-2",
      ops: [appendBlock("block-approved", "Approved")],
    });

    const response = await fetch(`http://127.0.0.1:${port}/apply/doc-1`, {
      method: "POST",
      headers,
      body,
    });
    expect(response.status).toBe(200);

    expect(stores.changes).toHaveLength(1);
    expect(stores.changes[0]).toMatchObject({
      kind: "DOC_EDITED",
      proposalId: "proposal-1",
      approvedByUserId: "user-2",
      requestedByUserId: "user-1",
      runId: "run-1",
    });
  });

  it("counts one revision per quiet burst of typing", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a");
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);
    expect(await revisionAt(base)).toBe(0);

    const fragment = client.document.getXmlFragment(DOC_BLOCKS_FIELD);
    fragment.push([
      createBlockElement({ id: "block-a", kind: "paragraph", level: null, text: "One" }, null),
    ]);
    fragment.push([
      createBlockElement({ id: "block-b", kind: "paragraph", level: null, text: "Two" }, null),
    ]);

    await untilRevision(base, 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await revisionAt(base)).toBe(1);

    fragment.push([
      createBlockElement({ id: "block-c", kind: "paragraph", level: null, text: "Three" }, null),
    ]);

    await untilRevision(base, 2);
    expect(xmlOf(client.document)).toContain("Three");
  });

  it("saves a pending change immediately and counts it once", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a", { revisionDebounceMs: 1_000 });
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;
    const authorization = { authorization: `Bearer ${secret}` };

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    client.document
      .getXmlFragment(DOC_BLOCKS_FIELD)
      .push([
        createBlockElement(
          { id: "block-saved", kind: "paragraph", level: null, text: "Saved text" },
          null,
        ),
      ]);

    await untilContent(base, "Saved text");

    const response = await fetch(`${base}/save/doc-1`, { method: "POST", headers: authorization });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ revision: 1 });
    expect(await revisionAt(base)).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await revisionAt(base)).toBe(1);
  });

  it("saves without pending changes and reports the current revision", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const service = serviceWith(stores, "instance-a", { revisionDebounceMs: 1_000 });
    const port = await service.listen(0);
    const base = `http://127.0.0.1:${port}`;

    const client = connect(port, "doc-1");
    await until(() => client.provider.synced);

    const response = await fetch(`${base}/save/doc-1`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ revision: 0 });
    expect(await revisionAt(base)).toBe(0);
  });

  it("stops serving a document room after another instance takes over its lease", async () => {
    const stores = memoryStores();
    await stores.snapshots.ensure("doc-1");
    const first = serviceWith(stores, "instance-a");
    const second = serviceWith(stores, "instance-b");
    const firstPort = await first.listen(0);
    const secondPort = await second.listen(0);

    let closed = false;
    const client = connect(firstPort, "doc-1", { onClose: () => (closed = true) });
    await until(() => client.provider.synced);

    stores.holders.delete("doc-1");
    const takeover = connect(secondPort, "doc-1");
    await until(() => takeover.provider.synced);

    await first.leases.renewAll();
    await until(() => closed);

    const snapshot = await fetch(`http://127.0.0.1:${firstPort}/snapshot/doc-1`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(snapshot.status).toBe(409);
  });

  it("refuses a second instance and names the holder", async () => {
    const stores = memoryStores();
    const first = serviceWith(stores, "instance-a");
    const second = serviceWith(stores, "instance-b");
    const firstPort = await first.listen(0);
    await second.listen(0);

    const client = connect(firstPort, "doc-held");
    await until(() => client.provider.synced);

    await expect(second.server.hocuspocus.openDirectConnection("doc-held")).rejects.toThrow(
      /instance-a/,
    );
  });
});
