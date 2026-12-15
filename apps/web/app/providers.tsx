"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { Theme } from "@v2/capabilities";
import type { ReactNode } from "react";

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";
import { ChatSessionProvider } from "@/src/ui/chat/chat-session";

export function Providers({
  theme = "system",
  chat = {},
  children,
}: {
  theme?: Theme;
  chat?: { readAloud?: boolean; readAloudVoice?: string };
  children: ReactNode;
}) {
  return (
    <ThemeProvider defaultTheme={theme}>
      <ChangesProvider>
        <ChatSessionProvider
          initialReadAloud={chat.readAloud}
          initialReadAloudVoice={chat.readAloudVoice}
        >
          {children}
        </ChatSessionProvider>
      </ChangesProvider>
    </ThemeProvider>
  );
}
