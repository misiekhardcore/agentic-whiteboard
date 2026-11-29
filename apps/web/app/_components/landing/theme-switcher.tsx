"use client";

import { ThemeSwitcher } from "@konopskidev/ui/components/theme-switcher";
import { useSyncExternalStore } from "react";

/*
 * `ThemeSwitcher` reads the stored choice from next-themes, which only knows it
 * on the client. Rendering it once hydrated keeps the server's "System" state
 * from surviving as a wrong pressed option; the placeholder is the switcher's
 * size so the header does not shift.
 */
const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

export function HeaderThemeSwitcher() {
  const hydrated = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (!hydrated) {
    return <div aria-hidden className="h-8 w-24" />;
  }

  return <ThemeSwitcher size="sm" aria-label="Theme" />;
}
