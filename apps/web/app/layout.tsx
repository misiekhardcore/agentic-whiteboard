import "./globals.css";

import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { FONT_CLASSNAMES } from "./fonts";
import { siteMetadata } from "./metadata/siteMetadata";
import { siteViewport } from "./metadata/siteViewport";
import { Providers } from "./providers";

import { THEME_COOKIE, themeClassOf, themeFromCookie, themeScript } from "@/src/server/theme";

export const metadata = siteMetadata;
export const viewport = siteViewport;
export default async function RootLayout({ children }: { children: ReactNode }) {
  const stored = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = themeFromCookie(stored);
  const className = `${FONT_CLASSNAMES} ${themeClassOf(theme)}`.trim();

  return (
    <html lang="en" className={className} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript() }} />
      </head>
      <body className="min-h-svh bg-background font-sans text-foreground antialiased">
        <Providers theme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
