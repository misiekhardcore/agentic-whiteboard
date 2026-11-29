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
    // next-themes (behind the library's ThemeProvider) renders an inline script
    // that sets the `dark` class before paint, so React must accept the DOM it
    // finds rather than the className it rendered.
    <html lang="en" className={FONT_CLASSNAMES} suppressHydrationWarning>
      <body className="min-h-svh bg-background font-sans text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
