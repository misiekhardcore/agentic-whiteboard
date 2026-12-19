"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { actionTextOf } from "../chat/agent-transcript";

import {
  browserSupportsSynthesis,
  cancelBrowserSpeech,
  speakWithBrowser,
  subscribeToNothing,
} from "./browser-speech";
import {
  chooseSpeechVoice,
  pendingSpeech,
  READ_ALOUD_LANGUAGE,
  speechErrorMessage,
} from "./read-aloud";
import { useSpeechVoices } from "./useSpeechVoices";

export type ReadAloud = {
  supported: boolean;
  isSpeaking: boolean;
  speakingId: string | null;
  error: string | null;
  cancel: () => void;
  readMessage: (message: UIMessage) => void;
};

function lastAssistantMessage(messages: readonly UIMessage[]): UIMessage | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant") return message;
  }

  return undefined;
}

function activeSpeakerId(
  isSpeaking: boolean,
  speakingId: string | null,
  messages: readonly UIMessage[],
): string | null {
  if (!isSpeaking) return null;
  if (speakingId !== null && messages.some((message) => message.id === speakingId)) {
    return speakingId;
  }
  return lastAssistantMessage(messages)?.id ?? speakingId;
}

export function useReadAloud({
  messages,
  isBusy,
  enabled,
  voiceName,
}: {
  messages: UIMessage[];
  isBusy: boolean;
  enabled: boolean;
  voiceName: string;
}): ReadAloud {
  const supported = useSyncExternalStore(subscribeToNothing, browserSupportsSynthesis, () => false);
  const voices = useSpeechVoices();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const spokenRef = useRef(new Map<string, number>());
  const stoppedRef = useRef(new Set<string>());
  const queuedRef = useRef(0);
  const generationRef = useRef(0);
  const messagesRef = useRef(messages);
  const wasEnabledRef = useRef(enabled);
  const skippingRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const speakSentences = useCallback(
    (sentences: string[], id: string) => {
      if (sentences.length === 0) return;

      const generation = generationRef.current;
      const voice = chooseSpeechVoice(voices, READ_ALOUD_LANGUAGE, voiceName);

      const settle = () => {
        queuedRef.current = Math.max(queuedRef.current - 1, 0);
        if (queuedRef.current === 0) {
          setIsSpeaking(false);
          setSpeakingId(null);
        }
      };

      for (const sentence of sentences) {
        queuedRef.current += 1;

        const current = () => generationRef.current === generation;

        speakWithBrowser({
          text: sentence,
          lang: READ_ALOUD_LANGUAGE,
          voice,
          handlers: {
            onStart: () => {
              if (!current()) return;
              setError(null);
              setIsSpeaking(true);
              setSpeakingId(id);
            },
            onEnd: () => {
              if (!current()) return;
              settle();
            },
            onError: (code) => {
              if (!current()) return;
              settle();
              setError(speechErrorMessage(code));
            },
          },
        });
      }
    },
    [voices, voiceName],
  );

  const halt = useCallback(() => {
    const reply = lastAssistantMessage(messagesRef.current);
    if (reply) {
      spokenRef.current.set(reply.id, actionTextOf(reply).length);
      stoppedRef.current.add(reply.id);
    }

    generationRef.current += 1;
    queuedRef.current = 0;
    cancelBrowserSpeech();
  }, []);

  const cancel = useCallback(() => {
    halt();
    setIsSpeaking(false);
    setSpeakingId(null);
    setError(null);
    skippingRef.current = false;
  }, [halt]);

  const readMessage = useCallback(
    (message: UIMessage) => {
      const text = actionTextOf(message);
      if (text.trim().length === 0) return;

      cancel();
      stoppedRef.current.delete(message.id);
      speakSentences(pendingSpeech(text, 0, true).utterances, message.id);
    },
    [cancel, speakSentences],
  );

  useEffect(() => {
    if (!supported) return;

    const reply = lastAssistantMessage(messages);
    const enabledJustNow = enabled && !wasEnabledRef.current;

    if (!enabled && wasEnabledRef.current) {
      cancel();
    }

    if (enabledJustNow && isBusy) {
      skippingRef.current = true;
    }

    wasEnabledRef.current = enabled;

    if (reply === undefined) return;

    const text = actionTextOf(reply);
    const spoken = spokenRef.current.get(reply.id) ?? 0;

    if (stoppedRef.current.has(reply.id)) {
      spokenRef.current.set(reply.id, text.length);
      return;
    }

    if (!enabled) {
      spokenRef.current.set(reply.id, text.length);
      return;
    }

    if (!isBusy && !spokenRef.current.has(reply.id)) {
      spokenRef.current.set(reply.id, text.length);
      return;
    }

    if (isBusy && skippingRef.current) {
      const skipped = pendingSpeech(text, spoken, false);
      spokenRef.current.set(reply.id, skipped.spoken);
      if (skipped.spoken > spoken) skippingRef.current = false;
      return;
    }

    const pending = pendingSpeech(text, spoken, !isBusy);
    spokenRef.current.set(reply.id, pending.spoken);
    speakSentences(pending.utterances, reply.id);
  }, [cancel, enabled, isBusy, messages, speakSentences, supported]);

  useEffect(() => halt, [halt]);

  const activeSpeakingId = activeSpeakerId(isSpeaking, speakingId, messages);

  return { supported, isSpeaking, speakingId: activeSpeakingId, error, cancel, readMessage };
}
