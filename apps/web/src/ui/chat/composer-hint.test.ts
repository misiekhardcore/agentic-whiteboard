import { describe, expect, it } from "vitest";

import { composerHint } from "./composer-hint";

const quiet = {
  dictationError: null,
  isListening: false,
  speechError: null,
  dictationSupported: true,
  readAloudSupported: true,
};

describe("composerHint", () => {
  it("keeps the keyboard hint as the default", () => {
    expect(composerHint(quiet)).toBe("Shift + Enter for a new line");
  });

  it("says it is listening while a dictation session runs", () => {
    expect(composerHint({ ...quiet, isListening: true })).toBe(
      "Listening… speak your prompt, then press the microphone again",
    );
  });

  it("shows a dictation error before anything else", () => {
    expect(
      composerHint({
        ...quiet,
        dictationError: "This browser blocked the microphone.",
        isListening: true,
      }),
    ).toBe("This browser blocked the microphone.");
  });

  it("shows a read-aloud error when the voice cannot speak", () => {
    expect(composerHint({ ...quiet, speechError: "No voice is installed." })).toBe(
      "No voice is installed.",
    );
  });

  it("explains a browser without speech recognition", () => {
    expect(composerHint({ ...quiet, dictationSupported: false })).toBe(
      "Voice input needs a browser with speech recognition, such as Chrome or Safari",
    );
  });

  it("explains a browser without speech synthesis", () => {
    expect(composerHint({ ...quiet, readAloudSupported: false })).toBe(
      "Read aloud needs a browser with speech synthesis.",
    );
  });
});
