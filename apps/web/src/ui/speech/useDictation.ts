"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { subscribeToNothing } from "./browser-speech";
import {
  type ComposerSelection,
  DICTATION_LANGUAGE,
  dictationErrorMessage,
  dictationTranscript,
  withTranscript,
} from "./dictation";

type DictationSession = { draft: string; selection: ComposerSelection };

export type DictationField = {
  draft: string;
  setDraft: (next: string) => void;
  findField: () => HTMLTextAreaElement | null;
};

export type Dictation = {
  supported: boolean;
  isListening: boolean;
  value: string;
  error: string | null;
  toggle: () => void;
  commit: () => void;
  discard: () => void;
};

function browserSupportsSpeech(): boolean {
  return Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);
}

export function useDictation({ draft, setDraft, findField }: DictationField): Dictation {
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const finalsRef = useRef<string[]>([]);
  const interimRef = useRef("");
  const transcriptRef = useRef("");
  const supported = useSyncExternalStore(subscribeToNothing, browserSupportsSpeech, () => false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<DictationSession | null>(null);
  const sessionRef = useRef<DictationSession | null>(null);
  const wasListeningRef = useRef(false);
  const caretRef = useRef<number | null>(null);
  const findFieldRef = useRef(findField);

  useEffect(() => {
    findFieldRef.current = findField;
  }, [findField]);

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) return;

    const recognition = new Recognition();
    recognition.lang = DICTATION_LANGUAGE;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.unspokenPunctuation = true;

    recognition.onstart = () => setIsListening(true);

    recognition.onresult = (event) => {
      let interim = "";

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const alternative = result?.[0];
        if (!result || !alternative) continue;

        if (result.isFinal) finalsRef.current.push(alternative.transcript);
        else interim = alternative.transcript;
      }

      interimRef.current = interim;
      const next = dictationTranscript(finalsRef.current, interimRef.current);
      transcriptRef.current = next;
      setTranscript(next);
    };

    recognition.onerror = (event) => {
      setError(dictationErrorMessage(event.error));
      setIsListening(false);
    };

    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;

    return () => {
      recognitionRef.current = null;
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    };
  }, []);

  const commitCaptured = useCallback(
    (captured: DictationSession, words: string) => {
      const inserted = withTranscript(captured.draft, captured.selection, words);
      if (!inserted) {
        findFieldRef.current()?.focus();
        return;
      }

      caretRef.current = inserted.caret;
      setDraft(inserted.text);
    },
    [setDraft],
  );

  useEffect(() => {
    if (isListening) {
      wasListeningRef.current = true;
      return;
    }
    if (!wasListeningRef.current) return;
    wasListeningRef.current = false;

    const captured = sessionRef.current;
    sessionRef.current = null;
    setSession(null);
    if (!captured) return;

    commitCaptured(captured, transcriptRef.current);
  }, [commitCaptured, isListening, transcript]);

  useEffect(() => {
    const caret = caretRef.current;
    if (caret === null) return;
    caretRef.current = null;

    const field = findFieldRef.current();
    if (!field) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  }, [draft]);

  function startRecognition() {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    finalsRef.current = [];
    interimRef.current = "";
    transcriptRef.current = "";
    setTranscript("");
    setError(null);

    try {
      recognition.start();
    } catch {
      return;
    }

    setIsListening(true);
  }

  function stopRecognition() {
    try {
      recognitionRef.current?.stop();
    } catch {
      return;
    }
  }

  function toggle() {
    if (isListening) {
      stopRecognition();
      return;
    }

    const field = findFieldRef.current();
    const captured: DictationSession = {
      draft,
      selection: {
        start: field?.selectionStart ?? draft.length,
        end: field?.selectionEnd ?? draft.length,
      },
    };

    sessionRef.current = captured;
    setSession(captured);
    startRecognition();
  }

  function commit() {
    const captured = sessionRef.current;
    if (!captured) return;

    wasListeningRef.current = false;
    sessionRef.current = null;
    setSession(null);
    setIsListening(false);
    stopRecognition();
    commitCaptured(captured, transcriptRef.current);
  }

  function discard() {
    wasListeningRef.current = false;
    sessionRef.current = null;
    setSession(null);
    setIsListening(false);
    stopRecognition();
    findFieldRef.current()?.focus();
  }

  const spoken = session ? withTranscript(session.draft, session.selection, transcript) : null;

  return { supported, isListening, value: spoken?.text ?? draft, error, toggle, commit, discard };
}
