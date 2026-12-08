"use client";

import { ThemeSwitcher } from "@konopskidev/ui/components/theme-switcher";
import { useSyncExternalStore } from "react";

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
