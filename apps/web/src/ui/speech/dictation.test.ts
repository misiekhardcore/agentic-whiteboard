import { describe, expect, it } from "vitest";

import {
  DICTATION_LANGUAGE,
  dictationErrorMessage,
  dictationTranscript,
  withTranscript,
} from "./dictation";

describe("withTranscript", () => {
  it("fills an empty draft and leaves the caret after the words", () => {
    expect(withTranscript("", { start: 0, end: 0 }, "Plan the schema")).toEqual({
      text: "Plan the schema",
      caret: 15,
    });
  });

  it("appends after existing text without adding a space", () => {
    expect(withTranscript("Design", { start: 6, end: 6 }, "the database")).toEqual({
      text: "Designthe database",
      caret: 18,
    });
  });

  it("keeps a space the draft already ends with", () => {
    expect(withTranscript("Design ", { start: 7, end: 7 }, "the database")).toEqual({
      text: "Design the database",
      caret: 19,
    });
  });

  it("inserts at the caret and keeps the text that follows", () => {
    expect(withTranscript("Design the API", { start: 7, end: 7 }, "a REST")).toEqual({
      text: "Design a RESTthe API",
      caret: 13,
    });
  });

  it("replaces the selected range", () => {
    expect(withTranscript("Plan the schema", { start: 9, end: 15 }, "database")).toEqual({
      text: "Plan the database",
      caret: 17,
    });
  });

  it("leaves a missing space when the text around the caret has none", () => {
    expect(withTranscript("Designthe API", { start: 6, end: 6 }, "a REST")).toEqual({
      text: "Designa RESTthe API",
      caret: 12,
    });
  });

  it("trims what the recognizer returned", () => {
    expect(withTranscript("", { start: 0, end: 0 }, "  hello there  ")).toEqual({
      text: "hello there",
      caret: 11,
    });
  });

  it("has nothing to insert for an empty transcript", () => {
    expect(withTranscript("Plan", { start: 4, end: 4 }, "   ")).toBeNull();
  });

  it("clamps a caret that sits past the end of the draft", () => {
    expect(withTranscript("Plan", { start: 99, end: 99 }, "the schema")).toEqual({
      text: "Planthe schema",
      caret: 14,
    });
  });
});

describe("dictationTranscript", () => {
  it("joins the finished phrases and the phrase being heard", () => {
    expect(dictationTranscript(["Plan the", " schema"], " for a blog")).toBe(
      "Plan the schema for a blog",
    );
  });

  it("ignores empty phrases", () => {
    expect(dictationTranscript([], "  hello ")).toBe("hello");
    expect(dictationTranscript([" hello ", " ", "world"], "")).toBe("hello world");
    expect(dictationTranscript([], "")).toBe("");
  });
});

describe("dictationErrorMessage", () => {
  it("tells the person to allow the microphone when access is blocked", () => {
    expect(dictationErrorMessage("not-allowed")).toMatch(/microphone/i);
    expect(dictationErrorMessage("service-not-allowed")).toMatch(/microphone/i);
  });

  it("explains a missing microphone, silence and an unreachable service", () => {
    expect(dictationErrorMessage("audio-capture")).toMatch(/microphone/i);
    expect(dictationErrorMessage("no-speech")).toMatch(/nothing/i);
    expect(dictationErrorMessage("network")).toMatch(/speech service/i);
  });

  it("stays quiet when the person stopped the dictation on purpose", () => {
    expect(dictationErrorMessage("aborted")).toBeNull();
  });

  it("offers a retry for anything else", () => {
    expect(dictationErrorMessage("language-not-supported")).toMatch(/try again/i);
  });

  it("dictates in US English", () => {
    expect(DICTATION_LANGUAGE).toBe("en-US");
  });
});
