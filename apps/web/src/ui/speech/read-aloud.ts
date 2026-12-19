export const READ_ALOUD_LANGUAGE = "en-US";

export const BROWSER_DEFAULT_VOICE = "__browser_default__";

export type SpeechVoice = {
  name: string;
  lang: string;
  default: boolean;
};

export type PendingSpeech = {
  utterances: string[];
  spoken: number;
};

const TERMINATORS = new Set([".", "!", "?", "…"]);

const CLOSING_MARKS = new Set(['"', "'", "”", "’", "»", ")", "]", "}", "*", "_", "~"]);

const ABBREVIATION_PRONUNCIATIONS: Record<string, string> = {
  "e.g.": "for example",
  "i.e.": "that is",
  "etc.": "et cetera",
  "vs.": "versus",
  "Mr.": "Mister",
  "Mrs.": "Missus",
  "Ms.": "Miss",
  "Dr.": "Doctor",
  "Prof.": "Professor",
  "St.": "Saint",
  "Fig.": "Figure",
  "approx.": "approximately",
};

const ABBREVIATIONS = new Set(
  Object.keys(ABBREVIATION_PRONUNCIATIONS).map((abbreviation) =>
    abbreviation.slice(0, -1).toLowerCase(),
  ),
);

const FENCE = "```";

function fenceOpenAt(reply: string, end: number): boolean {
  let count = 0;
  let index = reply.indexOf(FENCE, 0);

  while (index !== -1 && index < end) {
    count += 1;
    index = reply.indexOf(FENCE, index + FENCE.length);
  }

  return count % 2 === 1;
}

function endsWithAbbreviation(text: string): boolean {
  const word = /([A-Za-z][A-Za-z.]*)\.$/.exec(text)?.[1];
  if (!word) return false;

  return word.length === 1 || ABBREVIATIONS.has(word.toLowerCase());
}

function terminatorEnd(reply: string, at: number, final: boolean): number | null {
  let end = at + 1;

  while (end < reply.length && CLOSING_MARKS.has(reply.charAt(end))) {
    end += 1;
  }

  if (end === reply.length) return final ? end : null;
  return /\s/.test(reply.charAt(end)) ? end : null;
}

const IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;

const LINK = /\[([^\]]+)\]\([^)]*\)/g;

const BARE_URL = /https?:\/\/\S+/g;

const INLINE_CODE = /`([^`]+)`/g;

const HEADING = /^\s{0,3}#{1,6}\s+/gm;

const QUOTE = /^\s{0,3}>\s?/gm;

const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/gm;

const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm;

const TABLE_DELIMITER = /^(?=[^\n]*\|)[ \t|:-]*-[ \t|:-]*$/gm;

const EMPHASIS = /[*_~]{1,3}/g;

const KEYCAP = /[0-9#*]\uFE0F?\u20E3/gu;

const EMOJI = /\p{Extended_Pictographic}/gu;

const EMOJI_SEQUENCE_MARKS = /\p{Regional_Indicator}|\p{Emoji_Modifier}|\uFE0F|\u200D/gu;

function expandAbbreviations(text: string): string {
  let expanded = text;

  for (const [abbreviation, spoken] of Object.entries(ABBREVIATION_PRONUNCIATIONS)) {
    const escaped = abbreviation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "g");

    expanded = expanded.replace(pattern, (match, offset: number, whole: string) =>
      offset + match.length === whole.length ? `${spoken}.` : spoken,
    );
  }

  return expanded;
}

function spokenProse(markdown: string): string {
  return expandAbbreviations(
    markdown
      .replace(IMAGE, "$1")
      .replace(LINK, "$1")
      .replace(BARE_URL, " ")
      .replace(INLINE_CODE, "$1")
      .replace(HEADING, "")
      .replace(QUOTE, "")
      .replace(LIST_MARKER, "")
      .replace(RULE, "")
      .replace(TABLE_DELIMITER, "")
      .replace(KEYCAP, "")
      .replace(EMOJI, "")
      .replace(EMOJI_SEQUENCE_MARKS, "")
      .replace(EMPHASIS, "")
      .replace(/\|/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function baseLanguage(tag: string): string {
  return tag.toLowerCase().split("-")[0] ?? "";
}

export function pendingSpeech(reply: string, spoken: number, final: boolean): PendingSpeech {
  const start = Math.min(Math.max(spoken, 0), reply.length);
  const utterances: string[] = [];
  let cursor = start;
  let sentenceStart = start;
  let inFence = fenceOpenAt(reply, start);
  let consumed = start;

  const speak = (markdown: string) => {
    const text = spokenProse(markdown);
    if (text.length > 0) utterances.push(text);
  };

  const consume = (to: number) => {
    cursor = to;
    sentenceStart = to;
    consumed = to;
  };

  while (cursor < reply.length) {
    if (!inFence && reply.startsWith(FENCE, cursor)) {
      speak(reply.slice(sentenceStart, cursor));
      inFence = true;
      consume(cursor + FENCE.length);
      continue;
    }

    if (inFence) {
      if (reply.startsWith(FENCE, cursor)) {
        inFence = false;
        consume(cursor + FENCE.length);
        continue;
      }

      cursor += 1;
      continue;
    }

    const char = reply.charAt(cursor);

    if (char === "\n") {
      speak(reply.slice(sentenceStart, cursor));
      consume(cursor + 1);
      continue;
    }

    if (TERMINATORS.has(char)) {
      const end = terminatorEnd(reply, cursor, final);
      const abbreviation =
        char === "." && endsWithAbbreviation(reply.slice(sentenceStart, cursor + 1));

      if (end !== null && !abbreviation) {
        speak(reply.slice(sentenceStart, end));
        let next = end;
        while (next < reply.length && /\s/.test(reply.charAt(next))) next += 1;
        consume(next);
        continue;
      }
    }

    cursor += 1;
  }

  if (final) {
    if (!inFence) speak(reply.slice(sentenceStart));
    consumed = reply.length;
  }

  return { utterances, spoken: consumed };
}

function compareSpeechVoices(left: SpeechVoice, right: SpeechVoice): number {
  if (left.default !== right.default) return left.default ? -1 : 1;
  return left.name.localeCompare(right.name);
}

export function speechVoiceChoices<T extends SpeechVoice>(
  voices: readonly T[],
  language: string = READ_ALOUD_LANGUAGE,
): T[] {
  const languageBase = baseLanguage(language);
  const seen = new Set<string>();
  const choices: T[] = [];

  for (const voice of voices) {
    if (baseLanguage(voice.lang) !== languageBase || seen.has(voice.name)) continue;
    seen.add(voice.name);
    choices.push(voice);
  }

  return choices.sort(compareSpeechVoices);
}

export function chooseSpeechVoice<T extends SpeechVoice>(
  voices: readonly T[],
  language: string,
  preferredName: string,
): T | null {
  const choices = speechVoiceChoices(voices, language);
  const preferred = preferredName.trim();

  return choices.find((voice) => voice.name === preferred) ?? choices[0] ?? null;
}

export function speechErrorMessage(code: string): string | null {
  switch (code) {
    case "canceled":
    case "interrupted":
      return null;
    case "not-allowed":
      return "Read aloud is blocked. Allow audio for this site in your browser.";
    case "audio-busy":
    case "audio-hardware":
      return "The audio output is busy or unavailable. Check your speakers and try again.";
    case "network":
      return "The speech service could not be reached. Check your connection and try again.";
    case "language-unavailable":
    case "voice-unavailable":
      return "This browser has no voice for the reply language.";
    default:
      return "Read aloud stopped. Try again.";
  }
}
