import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { landing } from "@/app/_data/landing";
import { landingSectionPath, routes, signInPath, signUpPath } from "@/src/routes";
import { BrandLockup } from "@/src/ui/BrandLockup";
import { HeaderThemeSwitcher } from "@/src/ui/HeaderThemeSwitcher";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="container-page flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
        <BrandLockup href={routes.landing} textClassName="text-base" />

        <nav aria-label="Sections" className="hidden items-center gap-5 text-sm sm:flex">
          <Link
            href={landingSectionPath(landing.howItWorks.id)}
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            How it works
          </Link>
          <Link
            href={landingSectionPath(landing.surfaces.id)}
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            The workspace
          </Link>
          <Link
            href={routes.pricing}
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            Pricing
          </Link>
        </nav>

        <div className="ms-auto flex flex-wrap items-center gap-3">
          <HeaderThemeSwitcher />
          <Button asChild variant="ghost" size="sm">
            <Link href={signInPath()}>Sign in</Link>
          </Button>
          <Button asChild variant="primary" size="sm">
            <Link href={signUpPath()}>Start for free</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
