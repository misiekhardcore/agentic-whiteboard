"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@konopskidev/ui/components/tabs";
import { type BillingAudience, plansForAudience } from "@v2/contracts";

import { cn } from "./cn";
import { PlanCard } from "./plan-card";

import { landing } from "@/app/_data/landing";

const AUDIENCES: readonly BillingAudience[] = ["personal", "team"];

/**
 * The plan grid, split by who pays. Which plans each tab offers is a catalog
 * rule (`plansForAudience`), not copy, and choosing a paid plan follows the
 * call to action into sign-up with the choice still attached.
 */
export function PricingTabs() {
  const { tabs, featuredId } = landing.pricing;

  return (
    <Tabs defaultValue="personal" className="mt-12 gap-8 md:mt-16">
      <TabsList aria-label="Plan type">
        {AUDIENCES.map((audience) => (
          <TabsTrigger key={audience} value={audience}>
            {tabs[audience]}
          </TabsTrigger>
        ))}
      </TabsList>

      {AUDIENCES.map((audience) => {
        const plans = plansForAudience(audience);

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
                  featured={plan.id === featuredId && audience === "personal"}
                />
              ))}
            </div>

            {audience === "team" && (
              <p className="mt-6 text-center text-xs text-muted-foreground">
                Team and Enterprise include every Pro feature, billed per member with unlimited
                seats.
              </p>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
