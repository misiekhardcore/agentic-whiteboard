export const DICTATION_LANGUAGE = "en-US";

export type ComposerSelection = { start: number; end: number };

export function withTranscript(
  draft: string,
  selection: ComposerSelection,
  transcript: string,
): { text: string; caret: number } | null {
  const spoken = transcript.trim();
  if (spoken.length === 0) return null;

  const start = Math.min(Math.max(selection.start, 0), draft.length);
  const end = Math.min(Math.max(selection.end, start), draft.length);
  const before = draft.slice(0, start);
  const after = draft.slice(end);

  const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const trail = after.length > 0 && !/^\s/.test(after) ? " " : "";

  return {
    text: `${before}${lead}${spoken}${trail}${after}`,
    caret: before.length + lead.length + spoken.length,
  };
}

export function dictationTranscript(finals: string[], interim: string): string {
  return [...finals, interim]
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length > 0)
    .join(" ");
}

export function dictationErrorMessage(code: string): string | null {
  if (code === "aborted") return null;

  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow the microphone in your browser to dictate.";
    case "audio-capture":
      return "No microphone was found.";
    case "no-speech":
      return "Nothing was heard. Try again.";
    case "network":
      return "The speech service could not be reached. Check your connection and try again.";
    default:
      return "Voice input stopped. Try again.";
  }
}

export type ComposerHintInput = {
  dictationError: string | null;
  isListening: boolean;
  speechError: string | null;
  dictationSupported: boolean;
  isBusy: boolean;
};

export function composerHint({
  dictationError,
  isListening,
  speechError,
  dictationSupported,
  isBusy,
}: ComposerHintInput): string {
  if (dictationError) return dictationError;
  if (isListening) return "Listening… speak your prompt, then press the microphone again";
  if (speechError) return speechError;
  if (!dictationSupported) {
    return "Voice input needs a browser with speech recognition, such as Chrome or Safari";
  }
  return isBusy
    ? "Shift + Enter for a new line · Enter queues this prompt for the next turn"
    : "Shift + Enter for a new line";
}
