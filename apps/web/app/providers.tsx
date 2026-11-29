"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { ReactNode } from "react";

/**
 * The theme store every surface reads: the `.dark` class on `<html>`, system as
 * the first-run default. The root layout carries `suppressHydrationWarning`
 * because the provider's inline script sets the class before React hydrates.
 */
export function Providers({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}
