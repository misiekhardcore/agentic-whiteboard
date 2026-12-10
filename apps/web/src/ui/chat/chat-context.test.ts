import { describe, expect, it } from "vitest";

import {
  composerContextSentence,
  emptyChatSentence,
  EXAMPLE_PROMPTS,
  runWorkspaceIdOf,
  turnBodyFor,
} from "./chat-context";

const workspace = { workspaceId: "ws-1", workspaceName: "Launch plan" };

describe("the chat panel's surface context", () => {
  it("names the workspace the next run will act on", () => {
    expect(composerContextSentence(workspace)).toBe("The agent will act on “Launch plan”.");
    expect(composerContextSentence({ workspaceId: "ws-1", workspaceName: null })).toBe(
      "The agent will act on this workspace.",
    );
  });

  it("says when a surface gives the run no workspace", () => {
    expect(composerContextSentence(null)).toBe(
      "The agent will act on no workspace until you name one.",
    );
  });

  it("sends the workspace id only when the surface has one", () => {
    expect(runWorkspaceIdOf(workspace)).toBe("ws-1");
    expect(runWorkspaceIdOf(null)).toBeNull();

    expect(turnBodyFor("thread-1", workspace)).toEqual({
      threadId: "thread-1",
      workspaceId: "ws-1",
    });
    expect(turnBodyFor("thread-1", null)).toEqual({ threadId: "thread-1" });
  });

  it("asks for one next action when the person has no chats", () => {
    expect(emptyChatSentence(workspace)).toBe(
      "Ask the agent about “Launch plan”, and it will read the document or change the canvas.",
    );
    expect(emptyChatSentence(null)).toBe(
      "Describe the work you want to start, and the agent will take it from there.",
    );
  });

  it("offers dashboard example prompts that a person can send", () => {
    expect(EXAMPLE_PROMPTS.length).toBeGreaterThan(0);

    for (const prompt of EXAMPLE_PROMPTS) {
      expect(prompt.trim().length).toBeGreaterThan(0);
    }
  });
});
