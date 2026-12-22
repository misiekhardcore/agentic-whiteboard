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
import { useEffect, useMemo, useRef, useState, useActionState } from "react";

import { updatePreferencesAction } from "../actions";

import {
  BROWSER_DEFAULT_VOICE,
  READ_ALOUD_LANGUAGE,
  speechVoiceChoices,
} from "@/src/ui/speech/read-aloud";
import { useSpeechVoices } from "@/src/ui/speech/useSpeechVoices";

const THEME_OPTIONS: readonly { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function PreferencesForm({ preferences }: { preferences: Preferences }) {
  const { setTheme } = useTheme();
  const [state, formAction, pending] = useActionState(updatePreferencesAction, {
    error: null,
    values: preferences,
  });
  const voices = useSpeechVoices();
  const [values, setValues] = useState(preferences);
  const [trackedPreferences, setTrackedPreferences] = useState(JSON.stringify(preferences));
  const [trackedStateValues, setTrackedStateValues] = useState(JSON.stringify(state.values));
  const appliedTheme = useRef(preferences.theme);

  const preferencesSignature = JSON.stringify(preferences);
  const stateValuesSignature = JSON.stringify(state.values);
  if (preferencesSignature !== trackedPreferences) {
    setTrackedPreferences(preferencesSignature);
    setValues(preferences);
  } else if (stateValuesSignature !== trackedStateValues) {
    setTrackedStateValues(stateValuesSignature);
    setValues(state.values);
  }

  useEffect(() => {
    if (preferences.theme === appliedTheme.current) return;
    appliedTheme.current = preferences.theme;
    setTheme(preferences.theme);
  }, [preferences.theme, setTheme]);

  const choices = useMemo(() => speechVoiceChoices(voices, READ_ALOUD_LANGUAGE), [voices]);
  const storedMissing =
    values.readAloudVoice.length > 0 &&
    !choices.some((choice) => choice.name === values.readAloudVoice);
  const voiceValue = values.readAloudVoice === "" ? BROWSER_DEFAULT_VOICE : values.readAloudVoice;

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="preferences-theme">Theme</FieldLabel>
          <Select
            name="theme"
            value={values.theme}
            onValueChange={(value) =>
              setValues((current) => ({ ...current, theme: value as Theme }))
            }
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
            value={values.timeZone}
            onChange={(event) =>
              setValues((current) => ({ ...current, timeZone: event.target.value }))
            }
            placeholder="Europe/Warsaw"
            disabled={pending}
          />
          <FieldDescription>Dates and times in the product use this zone.</FieldDescription>
        </Field>
      </FieldGroup>

      <div className="stack border-t border-border pt-5">
        <div className="flex items-start justify-between gap-4">
          <div className="stack-tight">
            <Label htmlFor="read-aloud">Read agent replies aloud</Label>
            <p id="read-aloud-description" className="text-muted-foreground text-xs">
              Speaks each sentence as the agent writes it, using your browser&apos;s speech
              synthesis. Turning it off stops the queue immediately.
            </p>
          </div>
          <Switch
            id="read-aloud"
            name="readAloud"
            value="true"
            checked={values.readAloud}
            onCheckedChange={(checked) =>
              setValues((current) => ({ ...current, readAloud: checked === true }))
            }
            disabled={pending}
            aria-describedby="read-aloud-description"
          />
        </div>

        <div className="stack-tight">
          <Label htmlFor="read-aloud-voice">Voice</Label>
          <Select
            name="readAloudVoice"
            value={voiceValue}
            onValueChange={(value) =>
              setValues((current) => ({
                ...current,
                readAloudVoice: value === BROWSER_DEFAULT_VOICE ? "" : value,
              }))
            }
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
                <SelectItem value={values.readAloudVoice}>
                  {values.readAloudVoice} (not on this device)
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
