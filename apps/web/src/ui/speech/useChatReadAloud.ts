"use client";

import type { UIMessage } from "ai";

import type { ChatSession } from "../chat/chat-session";

import { useReadAloud } from "./useReadAloud";

export type ChatReadAloud = {
  supported: boolean;
  enabled: boolean;
  isSpeaking: boolean;
  speakingId: string | null;
  error: string | null;
  reader: ((message: UIMessage) => void) | undefined;
  toggle: () => void;
  stopPrompt: () => void;
  cancel: () => void;
};

export function useChatReadAloud(session: ChatSession): ChatReadAloud {
  const speech = useReadAloud({
    messages: session.messages,
    isBusy: session.streaming,
    enabled: session.readAloud,
    voiceName: session.readAloudVoice,
  });

  function toggle(): void {
    const next = !session.readAloud;
    if (!next) speech.cancel();
    void session.changeReadAloud(next);
  }

  function stopPrompt(): void {
    speech.cancel();
    void session.stopRun();
  }

  return {
    supported: speech.supported,
    enabled: session.readAloud,
    isSpeaking: speech.isSpeaking,
    speakingId: speech.speakingId,
    error: speech.error,
    reader: speech.supported ? speech.readMessage : undefined,
    toggle,
    stopPrompt,
    cancel: speech.cancel,
  };
}
