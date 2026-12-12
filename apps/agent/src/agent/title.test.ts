import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { describe, expect, it, vi } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { cleanTitle, nameThread, titleSource } from "./title";

type TitleRow = { id: string; title: string };

function memoryThreads(initial: TitleRow[]) {
  const rows = initial.map((row) => ({ ...row }));

  return {
    rows,
    threads: {
      rename: (id: string, title: string) => {
        const row = rows.find((one) => one.id === id);
        if (row === undefined) return Promise.reject(new Error(`No chat thread has the id ${id}.`));

        row.title = title;
        return Promise.resolve();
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
  it("writes the model's name", async () => {
    const { rows, threads } = memoryThreads([{ id: "thread-1", title: "Plan the invoicing" }]);
    const model = new ScriptedChatModel([new AIMessage('"Invoicing schema plan."')]);

    const named = await nameThread({
      threadId: "thread-1",
      messages: exchange,
      model,
      threads,
    });

    expect(named).toBe(true);
    expect(rows[0]).toMatchObject({ title: "Invoicing schema plan" });
    expect(model.calls[0]?.messages.at(-1)?.content).toContain("Plan the invoicing schema");
  });

  it("writes nothing and logs the failure when the thread is gone", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rows, threads } = memoryThreads([]);
    const model = new ScriptedChatModel([new AIMessage("A new name")]);

    const named = await nameThread({ threadId: "thread-gone", messages: exchange, model, threads });

    expect(named).toBe(false);
    expect(rows).toEqual([]);
    expect(logged).toHaveBeenCalledWith("[ai] titles", expect.anything());
  });
});
