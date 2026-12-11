import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import {
  branchPrefix,
  isCopiedMessage,
  messageSpan,
  messageTarget,
  prefixThrough,
} from "./messages";

function conversation() {
  return [
    new HumanMessage({ id: "m1", content: "Plan the schema" }),
    new AIMessage({
      id: "a1",
      content: "I will read the workspace.",
      tool_calls: [{ id: "call-1", name: "workspace.read", args: { workspaceId: "ws-1" } }],
    }),
    new ToolMessage({ tool_call_id: "call-1", content: '{"ok":true}', name: "workspace.read" }),
    new AIMessage({ id: "a2", content: "Here is the plan." }),
    new HumanMessage({ id: "m2", content: "Now the cache" }),
    new AIMessage({ id: "a3", content: "Here is the cache plan." }),
  ];
}

describe("messageSpan", () => {
  it("treats a prompt and its reply, tools included, as one message each", () => {
    const messages = conversation();

    expect(messageSpan(messages, "m1")).toMatchObject({ role: "user", start: 0, end: 0 });
    expect(messageSpan(messages, "a1")).toMatchObject({ role: "assistant", start: 1, end: 3 });
    expect(messageSpan(messages, "a2")).toBeNull();
    expect(messageSpan(messages, "a3")).toMatchObject({ role: "assistant", start: 5, end: 5 });
  });

  it("answers a message that is no longer live with null", () => {
    expect(messageSpan(conversation(), "gone")).toBeNull();
  });
});

describe("branchPrefix", () => {
  it("copies everything through a reply", () => {
    const copied = branchPrefix(conversation(), "a1");

    expect(copied).toHaveLength(4);
    expect(copied?.map((message) => message.content)).toEqual([
      "Plan the schema",
      "I will read the workspace.",
      '{"ok":true}',
      "Here is the plan.",
    ]);
  });

  it("ends at the person's own message", () => {
    const copied = branchPrefix(conversation(), "m2");

    expect(copied).toHaveLength(5);
    expect(copied?.at(-1)?.content).toBe("Now the cache");
  });

  it("marks every copied prompt as history", () => {
    const copied = branchPrefix(conversation(), "m2") ?? [];

    expect(copied.filter((message) => message.getType() === "human").every(isCopiedMessage)).toBe(
      true,
    );
    expect(copied.filter((message) => message.getType() === "ai").some(isCopiedMessage)).toBe(
      false,
    );
  });

  it("answers a message that is no longer live with null", () => {
    expect(branchPrefix(conversation(), "gone")).toBeNull();
  });
});

describe("prefixThrough", () => {
  it("keeps the turns before an edited prompt", () => {
    const prefix = prefixThrough(conversation(), "m2");

    expect(prefix?.map((message) => message.id)).toEqual(["m1", "a1", undefined, "a2", "m2"]);
  });
});

describe("messageTarget", () => {
  it("reports the prompt an edit replaces", () => {
    expect(messageTarget(conversation(), "m2")).toEqual({
      index: 4,
      role: "user",
      copied: false,
    });
  });

  it("reports a copied prompt as history", () => {
    const copied = branchPrefix(conversation(), "m1") ?? [];

    expect(messageTarget(copied, "m1")).toMatchObject({ copied: true });
  });
});
