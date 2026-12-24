import type { SpeechVoice } from "./read-aloud";

export const subscribeToNothing = () => () => undefined;

export function browserSupportsSynthesis(): boolean {
  return "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
}

export type BrowserSpeechHandlers = {
  onStart: () => void;
  onEnd: () => void;
  onError: (code: string) => void;
};

export function speakWithBrowser(input: {
  text: string;
  lang: string;
  voice: SpeechVoice | null;
  handlers: BrowserSpeechHandlers;
}): void {
  const utterance = new window.SpeechSynthesisUtterance(input.text);
  utterance.lang = input.lang;
  if (input.voice !== null) {
    const match = window.speechSynthesis
      .getVoices()
      .find((voice) => voice.name === input.voice?.name);
    if (match !== undefined) utterance.voice = match;
  }
  utterance.onstart = input.handlers.onStart;
  utterance.onend = input.handlers.onEnd;
  utterance.onerror = (event) => input.handlers.onError(event.error);
  window.speechSynthesis.speak(utterance);
}

export function cancelBrowserSpeech(): void {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function readBrowserVoices(): SpeechVoice[] {
  if (!("speechSynthesis" in window)) return [];

  return window.speechSynthesis.getVoices();
}

export function subscribeToVoiceChanges(listener: () => void): () => void {
  if (!("speechSynthesis" in window)) return () => undefined;

  const synthesis = window.speechSynthesis;
  if (typeof synthesis.addEventListener !== "function") return () => undefined;

  synthesis.addEventListener("voiceschanged", listener);
  return () => synthesis.removeEventListener("voiceschanged", listener);
}
