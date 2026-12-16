"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { Label } from "@konopskidev/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@konopskidev/ui/components/select";
import { Switch } from "@konopskidev/ui/components/switch";
import { useTheme } from "@konopskidev/ui/components/theme-provider";
import type { Preferences, Theme } from "@v2/capabilities";
import { useActionState, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { updatePreferencesAction } from "../actions";

import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";
import { READ_ALOUD_LANGUAGE, speechVoiceChoices } from "@/src/ui/speech/read-aloud";
import { useSpeechVoices } from "@/src/ui/speech/useSpeechVoices";

const THEME_OPTIONS: readonly { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const BROWSER_DEFAULT_VOICE = "__browser_default__";

export function PreferencesForm({ preferences }: { preferences: Preferences }) {
  const { setTheme } = useTheme();
  const [state, formAction, pending] = useActionState(
    updatePreferencesAction,
    EMPTY_AUTH_FORM_STATE,
  );
  const voices = useSpeechVoices();
  const [theme, setThemeChoice] = useState<Theme>(preferences.theme);
  const [readAloud, setReadAloud] = useState(preferences.readAloud);
  const [voice, setVoice] = useState(preferences.readAloudVoice);

  const choices = useMemo(() => speechVoiceChoices(voices, READ_ALOUD_LANGUAGE), [voices]);
  const storedMissing =
    preferences.readAloudVoice.length > 0 &&
    !choices.some((choice) => choice.name === preferences.readAloudVoice);
  const voiceValue = voice === "" ? BROWSER_DEFAULT_VOICE : voice;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const rawTimeZone = new FormData(event.currentTarget).get("timeZone");
    const timeZone = typeof rawTimeZone === "string" ? rawTimeZone.trim() : "";
    const changes: Partial<Preferences> = { theme, readAloud, readAloudVoice: voice };
    if (timeZone.length > 0) changes.timeZone = timeZone;
    formAction(changes);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="preferences-theme">Theme</FieldLabel>
          <Select
            value={theme}
            onValueChange={(value) => {
              const next = value as Theme;
              setThemeChoice(next);
              setTheme(next);
            }}
            disabled={pending}
          >
            <SelectTrigger id="preferences-theme" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THEME_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>
            System follows the operating system; the choice applies on every device.
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="preferences-time-zone">Time zone</FieldLabel>
          <Input
            id="preferences-time-zone"
            name="timeZone"
            defaultValue={preferences.timeZone}
            placeholder="Europe/Warsaw"
            disabled={pending}
          />
          <FieldDescription>Dates and times in the product use this zone.</FieldDescription>
        </Field>
      </FieldGroup>

      <div className="flex flex-col gap-5 border-t border-border pt-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="read-aloud">Read agent replies aloud</Label>
            <p id="read-aloud-description" className="text-muted-foreground text-xs">
              Speaks each sentence as the agent writes it, using your browser&apos;s speech
              synthesis. Turning it off stops the queue immediately.
            </p>
          </div>
          <Switch
            id="read-aloud"
            checked={readAloud}
            onCheckedChange={setReadAloud}
            disabled={pending}
            aria-describedby="read-aloud-description"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="read-aloud-voice">Voice</Label>
          <Select
            value={voiceValue}
            onValueChange={(value) => {
              setVoice(value === BROWSER_DEFAULT_VOICE ? "" : value);
            }}
            disabled={pending}
          >
            <SelectTrigger
              id="read-aloud-voice"
              aria-describedby="read-aloud-voice-description"
              className="w-64"
            >
              <SelectValue placeholder="Browser default" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={BROWSER_DEFAULT_VOICE}>Browser default</SelectItem>
              {!!storedMissing && (
                <SelectItem value={preferences.readAloudVoice}>
                  {preferences.readAloudVoice} (not on this device)
                </SelectItem>
              )}
              {choices.map((choice) => (
                <SelectItem key={choice.name} value={choice.name}>
                  {choice.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="read-aloud-voice-description" className="text-muted-foreground text-xs">
            {choices.length === 0
              ? "Your browser has not offered an English voice yet. It appears once the list has loaded."
              : "Voices come from your browser and operating system, so the list differs between devices."}
          </p>
        </div>
      </div>

      {state.error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {!!state.notice && (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}
