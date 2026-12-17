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
  onDraftChange: (next: string) => void;
  findField: () => HTMLTextAreaElement | null;
};

export type Dictation = {
  supported: boolean;
  isListening: boolean;
  error: string | null;
  toggle: (listening: boolean) => void;
  commit: () => void;
  discard: () => void;
};

function browserSupportsSpeech(): boolean {
  return Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);
}

export function useDictation({ onDraftChange, findField }: DictationField): Dictation {
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const finalsRef = useRef<string[]>([]);
  const interimRef = useRef("");
  const transcriptRef = useRef("");
  const supported = useSyncExternalStore(subscribeToNothing, browserSupportsSpeech, () => false);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caretVersion, setCaretVersion] = useState(0);
  const sessionRef = useRef<DictationSession | null>(null);
  const caretRef = useRef<number | null>(null);
  const findFieldRef = useRef(findField);
  const onDraftChangeRef = useRef(onDraftChange);

  useEffect(() => {
    findFieldRef.current = findField;
    onDraftChangeRef.current = onDraftChange;
  }, [findField, onDraftChange]);

  const applyTranscript = useCallback(
    (captured: DictationSession, words: string, restoreCaret: boolean) => {
      const inserted = withTranscript(captured.draft, captured.selection, words);
      onDraftChangeRef.current(inserted?.text ?? captured.draft);

      if (!inserted) {
        if (restoreCaret) findFieldRef.current()?.focus();
        return;
      }

      if (restoreCaret) {
        caretRef.current = inserted.caret;
        setCaretVersion((version) => version + 1);
      }
    },
    [],
  );

  const finish = useCallback(() => {
    const captured = sessionRef.current;
    if (!captured) return;

    sessionRef.current = null;
    setIsListening(false);
    applyTranscript(captured, transcriptRef.current, true);
  }, [applyTranscript]);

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

      const captured = sessionRef.current;
      if (captured) applyTranscript(captured, next, false);
    };

    recognition.onerror = (event) => {
      setError(dictationErrorMessage(event.error));
      setIsListening(false);
      finish();
    };

    recognition.onend = () => {
      setIsListening(false);
      finish();
    };

    recognitionRef.current = recognition;

    return () => {
      recognitionRef.current = null;
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    };
  }, [applyTranscript, finish]);

  useEffect(() => {
    if (caretVersion === 0) return;

    const caret = caretRef.current;
    if (caret === null) return;
    caretRef.current = null;

    const field = findFieldRef.current();
    if (!field) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  }, [caretVersion]);

  function startRecognition() {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    finalsRef.current = [];
    interimRef.current = "";
    transcriptRef.current = "";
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

  function toggle(listening: boolean) {
    if (!listening) {
      stopRecognition();
      return;
    }

    const field = findFieldRef.current();
    if (!field) return;

    sessionRef.current = {
      draft: field.value,
      selection: { start: field.selectionStart, end: field.selectionEnd },
    };
    startRecognition();
  }

  function commit() {
    const captured = sessionRef.current;
    if (!captured) return;

    sessionRef.current = null;
    setIsListening(false);
    stopRecognition();
    applyTranscript(captured, transcriptRef.current, false);
  }

  function discard() {
    const captured = sessionRef.current;
    sessionRef.current = null;
    setIsListening(false);
    stopRecognition();
    if (captured) onDraftChangeRef.current(captured.draft);
    findFieldRef.current()?.focus();
  }

  return { supported, isListening, error, toggle, commit, discard };
}
