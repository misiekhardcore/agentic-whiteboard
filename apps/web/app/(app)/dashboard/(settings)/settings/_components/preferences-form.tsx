"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { Label } from "@konopskidev/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@konopskidev/ui/components/native-select";
import { Switch } from "@konopskidev/ui/components/switch";
import { useTheme } from "@konopskidev/ui/components/theme-provider";
import type { PersonProfile } from "@v2/capabilities";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { updatePreferencesAction } from "../actions";

import { setReadAloudAction, setReadAloudVoiceAction } from "@/app/(app)/preferences-actions";
import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";
import { READ_ALOUD_LANGUAGE, speechVoiceChoices } from "@/src/ui/speech/read-aloud";
import { useSpeechVoices } from "@/src/ui/speech/useSpeechVoices";

export function PreferencesForm({ profile }: { profile: PersonProfile }) {
  const { setTheme } = useTheme();
  const [state, formAction, pending] = useActionState(
    updatePreferencesAction,
    EMPTY_AUTH_FORM_STATE,
  );
  const voices = useSpeechVoices();
  const [readAloud, setReadAloud] = useState(profile.readAloud);
  const [feedback, setFeedback] = useState<{ error: string } | { notice: string } | null>(null);
  const [savingPreference, startTransition] = useTransition();
  const confirmedVoice = useRef(profile.readAloudVoice);
  const voiceSelect = useRef<HTMLSelectElement>(null);

  const choices = useMemo(() => speechVoiceChoices(voices, READ_ALOUD_LANGUAGE), [voices]);
  const storedMissing =
    profile.readAloudVoice.length > 0 &&
    !choices.some((choice) => choice.name === profile.readAloudVoice);
  const statusText = savingPreference
    ? "Saving…"
    : feedback !== null && "notice" in feedback
      ? feedback.notice
      : "";

  useEffect(() => {
    if (voiceSelect.current !== null) voiceSelect.current.value = confirmedVoice.current;
  }, [choices]);

  function savePreference({
    apply,
    revert,
    action,
  }: {
    apply?: () => void;
    revert?: () => void;
    action: () => Promise<{ ok: true; notice: string } | { ok: false; error: string }>;
  }) {
    apply?.();
    setFeedback(null);

    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        revert?.();
        setFeedback({ error: result.error });
        return;
      }

      setFeedback({ notice: result.notice });
    });
  }

  function changeReadAloud(enabled: boolean) {
    savePreference({
      apply: () => setReadAloud(enabled),
      revert: () => setReadAloud(!enabled),
      action: () => setReadAloudAction(enabled),
    });
  }

  function changeVoice(select: HTMLSelectElement) {
    const next = select.value;
    const previous = confirmedVoice.current;

    savePreference({
      revert: () => {
        select.value = previous;
      },
      action: async () => {
        const result = await setReadAloudVoiceAction(next);
        if (result.ok) confirmedVoice.current = next;
        return result;
      },
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <form action={formAction} className="flex flex-col gap-4">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="preferences-theme">Theme</FieldLabel>
            <select
              id="preferences-theme"
              name="theme"
              defaultValue={profile.theme}
              onChange={(event) => setTheme(event.target.value)}
              className="border-input bg-background h-9 rounded-md border px-3 text-sm"
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
            <FieldDescription>
              System follows the operating system; the choice applies on every device.
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="preferences-time-zone">Time zone</FieldLabel>
            <Input
              id="preferences-time-zone"
              name="timeZone"
              defaultValue={profile.timeZone}
              placeholder="Europe/Warsaw"
            />
            <FieldDescription>Dates and times in the product use this zone.</FieldDescription>
          </Field>
        </FieldGroup>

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
            onCheckedChange={changeReadAloud}
            disabled={savingPreference}
            aria-describedby="read-aloud-description"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="read-aloud-voice">Voice</Label>
          <NativeSelect
            ref={voiceSelect}
            id="read-aloud-voice"
            defaultValue={profile.readAloudVoice}
            onChange={(event) => changeVoice(event.currentTarget)}
            disabled={savingPreference}
            aria-describedby="read-aloud-voice-description"
            className="max-w-xs"
          >
            <NativeSelectOption value="">Browser default</NativeSelectOption>
            {!!storedMissing && (
              <NativeSelectOption value={profile.readAloudVoice}>
                {profile.readAloudVoice} (not on this device)
              </NativeSelectOption>
            )}
            {choices.map((choice) => (
              <NativeSelectOption key={choice.name} value={choice.name}>
                {choice.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p id="read-aloud-voice-description" className="text-muted-foreground text-xs">
            {choices.length === 0
              ? "Your browser has not offered an English voice yet. It appears once the list has loaded."
              : "Voices come from your browser and operating system, so the list differs between devices."}
          </p>
        </div>

        {feedback !== null && "error" in feedback && (
          <Alert variant="destructive">
            <AlertDescription>{feedback.error}</AlertDescription>
          </Alert>
        )}

        <p role="status" className="text-muted-foreground text-xs">
          {statusText}
        </p>
      </div>
    </div>
  );
}
