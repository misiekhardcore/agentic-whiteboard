import { howItWorks } from "./howItWorks";

import { landingSectionPath, signUpPath } from "@/src/routes";

export const hero = {
  eyebrow: "Early access",
  title: {
    lead: "An ",
    accent: "agentic workspace",
    trail: " for whatever you’re building",
  },
  lead: "An infinite canvas where you and your agents sketch, map and refine ideas together — from messy first thought to something you can ship.",
  primaryCta: {
    label: "Start building for free",
    href: signUpPath(),
  },
  secondaryCta: {
    label: "See how it works",
    href: landingSectionPath(howItWorks.id),
  },
} as const;
