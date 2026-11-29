import { PricingTabs } from "./pricing-tabs";

import { landing } from "@/app/_data/landing";

/**
 * The plans section. Prices, credits and limits are read from the catalog, so
 * this file holds layout and the section's own copy only.
 */
export function Pricing() {
  const { id, eyebrow, title, lead, note } = landing.pricing;

  return (
    <section id={id} aria-labelledby="pricing-heading" className="scroll-mt-20 border-t">
      <div className="container-page py-20 lg:py-28">
        <header className="max-w-2xl">
          <p className="flex items-center gap-2.5 font-mono text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-primary" />
            {eyebrow}
          </p>
          <h2 id="pricing-heading" className="section-title mt-4 text-balance">
            {title}
          </h2>
          <p className="mt-4 font-serif text-lead text-pretty text-muted-foreground">{lead}</p>
        </header>

        <PricingTabs />

        <p className="mt-8 flex items-center gap-2 font-mono text-xs tracking-[0.12em] text-muted-foreground uppercase">
          <span aria-hidden="true" className="size-1 rotate-45 bg-primary/60" />
          {note}
        </p>
      </div>
    </section>
  );
}
