import { Pricing } from "./pricing";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

export function PricingPage() {
  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Pricing />
      </main>
      <SiteFooter />
    </div>
  );
}
