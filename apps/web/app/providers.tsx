"use client";

import { ThemeProvider } from "@konopskidev/ui/components/theme-provider";
import type { Theme } from "@v2/capabilities";
import type { ReactNode } from "react";

import { ChatSessionProvider } from "@/src/ui/chat/chat-session";

export function Providers({
  theme = "system",
  chat,
  children,
}: {
  theme?: Theme;
  chat?: { readAloud: boolean; readAloudVoice: string };
  children: ReactNode;
}) {
  const content =
    chat === undefined ? (
      children
    ) : (
      <ChatSessionProvider
        initialReadAloud={chat.readAloud}
        initialReadAloudVoice={chat.readAloudVoice}
      >
        {children}
      </ChatSessionProvider>
    );

  return <ThemeProvider defaultTheme={theme}>{content}</ThemeProvider>;
}
