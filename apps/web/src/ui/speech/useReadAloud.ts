"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { actionTextOf } from "../chat/agent-transcript";

import {
  browserSupportsSynthesis,
  cancelBrowserSpeech,
  readBrowserVoices,
  speakWithBrowser,
  subscribeToNothing,
  subscribeToVoiceChanges,
} from "./browser-speech";
import {
  chooseSpeechVoice,
  pendingSpeech,
  READ_ALOUD_LANGUAGE,
  speechErrorMessage,
} from "./read-aloud";
import type { SpeechVoice } from "./read-aloud";

export function useSpeechVoices(): SpeechVoice[] {
  const [voices, setVoices] = useState<SpeechVoice[]>([]);

  useEffect(() => {
    const load = () => setVoices(readBrowserVoices());

    load();
    return subscribeToVoiceChanges(load);
  }, []);

  return voices;
}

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
              queuedRef.current = Math.max(queuedRef.current - 1, 0);
              if (queuedRef.current === 0) {
                setIsSpeaking(false);
                setSpeakingId(null);
              }
            },
            onError: (code) => {
              if (!current()) return;
              queuedRef.current = Math.max(queuedRef.current - 1, 0);
              setError(speechErrorMessage(code));
              if (queuedRef.current === 0) {
                setIsSpeaking(false);
                setSpeakingId(null);
              }
            },
          },
        });
      }
    },
    [voices, voiceName],
  );

  const cancel = useCallback(() => {
    const reply = lastAssistantMessage(messagesRef.current);
    if (reply) spokenRef.current.set(reply.id, actionTextOf(reply).length);

    generationRef.current += 1;
    queuedRef.current = 0;
    cancelBrowserSpeech();
    setIsSpeaking(false);
    setSpeakingId(null);
    setError(null);
    skippingRef.current = false;
  }, []);

  const readMessage = useCallback(
    (message: UIMessage) => {
      const text = actionTextOf(message);
      if (!supported || text.trim().length === 0) return;

      cancel();
      speakSentences(pendingSpeech(text, 0, true).utterances, message.id);
    },
    [cancel, speakSentences, supported],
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

    if (!isBusy) {
      if (!enabled) {
        spokenRef.current.set(reply.id, text.length);
        return;
      }

      if (!spokenRef.current.has(reply.id)) {
        spokenRef.current.set(reply.id, text.length);
        return;
      }

      const pending = pendingSpeech(text, spoken, true);
      spokenRef.current.set(reply.id, pending.spoken);
      speakSentences(pending.utterances, reply.id);
      return;
    }

    if (!enabled) {
      spokenRef.current.set(reply.id, text.length);
      return;
    }

    if (skippingRef.current) {
      const skipped = pendingSpeech(text, spoken, false);
      spokenRef.current.set(reply.id, skipped.spoken);
      if (skipped.spoken > spoken) skippingRef.current = false;
      return;
    }

    const pending = pendingSpeech(text, spoken, false);
    spokenRef.current.set(reply.id, pending.spoken);
    speakSentences(pending.utterances, reply.id);
  }, [cancel, enabled, isBusy, messages, speakSentences, supported]);

  useEffect(() => {
    const spoken = spokenRef.current;
    return () => {
      const reply = lastAssistantMessage(messagesRef.current);
      if (reply) spoken.set(reply.id, actionTextOf(reply).length);
      generationRef.current += 1;
      queuedRef.current = 0;
      cancelBrowserSpeech();
    };
  }, []);

  return { supported, isSpeaking, speakingId, error, cancel, readMessage };
}
