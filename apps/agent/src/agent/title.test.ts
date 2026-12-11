import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { cleanTitle, nameThread, titleSource } from "./title";

type TitleRow = { id: string; title: string; titleGeneratedAt: Date | null };

function memoryThreads(initial: TitleRow[]) {
  const rows = initial.map((row) => ({ ...row }));

  return {
    rows,
    threads: {
      findById: (id: string) => Promise.resolve(rows.find((row) => row.id === id) ?? null),
      nameGeneratedThread: (id: string, input: { title: string; now: Date }) => {
        const row = rows.find((one) => one.id === id);
        if (row === undefined || row.titleGeneratedAt !== null) return Promise.resolve(false);

        row.title = input.title;
        row.titleGeneratedAt = input.now;
        return Promise.resolve(true);
      },
    },
  };
}

const exchange: BaseMessage[] = [
  new HumanMessage({ id: "m1", content: "Plan the invoicing schema for the launch" }),
  new AIMessage({ id: "a1", content: "Here is the plan: three tables and a migration." }),
];

describe("the source a title is made from", () => {
  it("reads the first prompt and the first reply", () => {
    expect(titleSource(exchange)).toBe(
      "Plan the invoicing schema for the launch\n\nHere is the plan: three tables and a migration.",
    );
  });

  it("uses the prompt alone when the turn produced no reply", () => {
    expect(titleSource([exchange[0] as BaseMessage])).toBe(
      "Plan the invoicing schema for the launch",
    );
  });

  it("caps the source at 2000 characters", () => {
    const long = new HumanMessage({ id: "m1", content: "x".repeat(3_000) });

    expect(titleSource([long])).toHaveLength(2_000);
  });
});

describe("the reply a title is cleaned to", () => {
  it("takes one line, collapses whitespace and drops quotes and a full stop", () => {
    expect(cleanTitle('  "  Invoicing   schema  plan. "  ')).toBe("Invoicing schema plan");
  });

  it("keeps the first line only", () => {
    expect(cleanTitle("Invoicing schema\n\nA second paragraph")).toBe("Invoicing schema");
  });

  it("caps the title at 120 characters", () => {
    expect(cleanTitle("y".repeat(200))).toHaveLength(120);
  });

  it("answers nothing when the reply has no usable text", () => {
    expect(cleanTitle('  "\n"  ')).toBe("");
  });
});

describe("naming a thread", () => {
  it("writes the model's name once and stamps the row", async () => {
    const { rows, threads } = memoryThreads([
      { id: "thread-1", title: "Plan the invoicing", titleGeneratedAt: null },
    ]);
    const model = new ScriptedChatModel([new AIMessage('"Invoicing schema plan."')]);
    const now = new Date("2026-12-11T10:00:00.000Z");

    const named = await nameThread({
      threadId: "thread-1",
      messages: exchange,
      model,
      threads,
      now: () => now,
    });

    expect(named).toBe(true);
    expect(rows[0]).toMatchObject({
      title: "Invoicing schema plan",
      titleGeneratedAt: now,
    });
    expect(model.calls[0]?.messages.at(-1)?.content).toContain("Plan the invoicing schema");
  });

  it("does nothing on a later turn, when the title is already settled", async () => {
    const { threads } = memoryThreads([
      {
        id: "thread-1",
        title: "Invoicing",
        titleGeneratedAt: new Date("2026-12-10T10:00:00.000Z"),
      },
    ]);
    const model = new ScriptedChatModel([new AIMessage("A new name")]);

    const named = await nameThread({
      threadId: "thread-1",
      messages: exchange,
      model,
      threads,
    });

    expect(named).toBe(false);
    expect(model.calls).toHaveLength(0);
  });

  it("calls no model for a thread that is already gone", async () => {
    const { threads } = memoryThreads([]);
    const model = new ScriptedChatModel([new AIMessage("A new name")]);

    const named = await nameThread({ threadId: "thread-gone", messages: exchange, model, threads });

    expect(named).toBe(false);
    expect(model.calls).toHaveLength(0);
  });
});
