"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@konopskidev/ui/components/tabs";
import { plansFor, type PlanAudience } from "@v2/capabilities";

import { cn } from "./cn";
import { PlanCard } from "./plan-card";

import { landing } from "@/app/_data/landing";

const TABS: readonly { audience: PlanAudience; label: "personal" | "team" }[] = [
  { audience: "person", label: "personal" },
  { audience: "organization", label: "team" },
];

export function PricingTabs() {
  const { tabs, featuredId } = landing.pricing;

  return (
    <Tabs defaultValue="person" className="mt-12 gap-8 md:mt-16">
      <TabsList aria-label="Plan type">
        {TABS.map(({ audience, label }) => (
          <TabsTrigger key={audience} value={audience}>
            {tabs[label]}
          </TabsTrigger>
        ))}
      </TabsList>

      {TABS.map(({ audience }) => {
        const plans = plansFor(audience);

        return (
          <TabsContent key={audience} value={audience}>
            <div
              className={cn(
                "grid gap-6",
                plans.length === 2 ? "mx-auto max-w-3xl md:grid-cols-2" : "md:grid-cols-3",
              )}
            >
              {plans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  featured={Boolean(plan.id === featuredId && audience === "person")}
                />
              ))}
            </div>

            {audience === "organization" && (
              <p className="mt-6 text-center text-xs text-muted-foreground">
                Team and Enterprise are billed per seat; every plan includes the same agent, canvas,
                docs and board.
              </p>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
