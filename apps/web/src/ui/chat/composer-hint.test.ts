import { describe, expect, it } from "vitest";

import { composerHint, COMPOSER_BUSY_HINT } from "./composer-hint";

const quiet = {
  isListening: false,
  busy: false,
  dictationSupported: true,
  readAloudSupported: true,
};

describe("composerHint", () => {
  it("keeps the keyboard hint as the default", () => {
    expect(composerHint(quiet)).toBe("Shift + Enter for a new line");
  });

  it("names the queue behavior while the agent is busy", () => {
    expect(composerHint({ ...quiet, busy: true })).toBe(COMPOSER_BUSY_HINT);
    expect(composerHint({ ...quiet, busy: true })).toBe(
      "Shift + Enter for a new line · Enter queues this prompt for the next turn",
    );
  });

  it("says it is listening while a dictation session runs, even while busy", () => {
    expect(composerHint({ ...quiet, isListening: true, busy: true })).toBe(
      "Listening… speak your prompt, then press the microphone again",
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
