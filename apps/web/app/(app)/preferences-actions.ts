"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import type { SettingsResult } from "@/src/server/settings";
import { saveReadAloud, saveReadAloudVoice } from "@/src/server/settings";

export async function setReadAloudAction(enabled: boolean): Promise<SettingsResult> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const result = await saveReadAloud({ enabled, session, headers: await headers() });
  if (result.ok) refresh();

  return result;
}

export async function setReadAloudVoiceAction(voice: string): Promise<SettingsResult> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const result = await saveReadAloudVoice({ voice, session, headers: await headers() });
  if (result.ok) refresh();

  return result;
}
