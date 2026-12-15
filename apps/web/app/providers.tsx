"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { Preferences } from "@v2/capabilities";
import type { ReactNode } from "react";

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";
import { ChatSessionProvider } from "@/src/ui/chat/chat-session";

export function Providers({
  preferences = {},
  children,
}: {
  preferences?: Partial<Preferences>;
  children: ReactNode;
}) {
  return (
    <ThemeProvider defaultTheme={preferences.theme}>
      <ChangesProvider>
        <ChatSessionProvider
          initialReadAloud={preferences.readAloud}
          initialReadAloudVoice={preferences.readAloudVoice}
        >
          {children}
        </ChatSessionProvider>
      </ChangesProvider>
    </ThemeProvider>
  );
}
