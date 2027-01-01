export const COMPOSER_BUSY_HINT =
  "Shift + Enter for a new line · Enter queues this prompt for the next turn";

export type ComposerHintInput = {
  isListening: boolean;
  busy: boolean;
  dictationSupported: boolean;
  readAloudSupported: boolean;
};

export function composerHint({
  isListening,
  busy,
  dictationSupported,
  readAloudSupported,
}: ComposerHintInput): string {
  if (isListening) return "Listening… speak your prompt, then press the microphone again";
  if (busy) return COMPOSER_BUSY_HINT;
  if (!dictationSupported) {
    return "Voice input needs a browser with speech recognition, such as Chrome or Safari";
  }
  if (!readAloudSupported) {
    return "Read aloud needs a browser with speech synthesis.";
  }
  return "Shift + Enter for a new line";
}
