"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { Preferences } from "@v2/capabilities";
import type { ReactNode } from "react";

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";

export function Providers({
  preferences = {},
  children,
}: {
  preferences?: Partial<Preferences>;
  children: ReactNode;
}) {
  return (
    <ThemeProvider defaultTheme={preferences.theme}>
      <ChangesProvider>{children}</ChangesProvider>
    </ThemeProvider>
  );
}
