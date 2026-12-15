"use client";

import { useEffect, useState } from "react";

import { readBrowserVoices, subscribeToVoiceChanges } from "./browser-speech";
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
