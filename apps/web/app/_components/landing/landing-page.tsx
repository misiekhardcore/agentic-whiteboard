import { AudienceStrip } from "./audience-strip";
import { ClosingCta } from "./closing-cta";
import { FeatureShowcase } from "./feature-showcase";
import { Hero } from "./hero";
import { HowItWorks } from "./how-it-works";
import { Pricing } from "./pricing";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { StructuredData } from "./structured-data";

/**
 * The public page, in the order a stranger reads it: what this is, who it is
 * for, how it works, the product itself, what it costs, and one way in.
 */
export function LandingPage() {
  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <StructuredData />
        <Hero />
        <AudienceStrip />
        <HowItWorks />
        <FeatureShowcase />
        <Pricing />
        <ClosingCta />
      </main>
      <SiteFooter />
    </div>
  );
}
