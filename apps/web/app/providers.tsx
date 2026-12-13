"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { Theme } from "@v2/capabilities";
import type { ReactNode } from "react";

export function Providers({ children, theme }: { children: ReactNode; theme: Theme }) {
  return <ThemeProvider defaultTheme={theme}>{children}</ThemeProvider>;
}
