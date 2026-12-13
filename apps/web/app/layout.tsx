import "./globals.css";

import type { ReactNode } from "react";

import { FONT_CLASSNAMES } from "./fonts";
import { siteMetadata } from "./metadata/siteMetadata";
import { siteViewport } from "./metadata/siteViewport";
import { Providers } from "./providers";

export const metadata = siteMetadata;
export const viewport = siteViewport;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={FONT_CLASSNAMES}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="min-h-svh bg-background font-sans text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
