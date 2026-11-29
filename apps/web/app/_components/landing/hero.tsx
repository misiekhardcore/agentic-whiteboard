import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { CanvasMock } from "./surface-mocks";

import { landing } from "@/app/_data/landing";

/**
 * The first screen: one headline, one sentence and one action, over the
 * product's own canvas rendered as markup rather than a screenshot.
 */
export function Hero() {
  const { hero } = landing;

  return (
    <section className="topo-bg border-b">
      <div className="container-page flex flex-col items-center gap-6 pt-20 pb-16 text-center lg:pt-28">
        <p className="flex items-center gap-2.5 font-mono text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-primary" />
          {hero.eyebrow}
        </p>

        <h1 className="max-w-4xl font-display text-display font-bold text-balance">
          {hero.title.lead}
          <span className="brand-gradient">{hero.title.accent}</span>
          {hero.title.trail}
        </h1>

        <p className="max-w-2xl font-serif text-lead text-pretty text-muted-foreground">
          {hero.lead}
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Button asChild variant="primary" size="lg">
            <Link href={hero.primaryCta.href}>{hero.primaryCta.label}</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href={hero.secondaryCta.href}>{hero.secondaryCta.label}</Link>
          </Button>
        </div>

        <div className="mt-10 w-full max-w-3xl">
          <CanvasMock />
        </div>
      </div>
    </section>
  );
}
