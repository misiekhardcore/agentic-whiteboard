export type ComposerHintInput = {
  dictationError: string | null;
  isListening: boolean;
  speechError: string | null;
  dictationSupported: boolean;
};

export function composerHint({
  dictationError,
  isListening,
  speechError,
  dictationSupported,
}: ComposerHintInput): string {
  if (dictationError) return dictationError;
  if (isListening) return "Listening… speak your prompt, then press the microphone again";
  if (speechError) return speechError;
  if (!dictationSupported) {
    return "Voice input needs a browser with speech recognition, such as Chrome or Safari";
  }
  return "Shift + Enter for a new line";
}
