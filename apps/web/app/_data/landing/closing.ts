import { howItWorks } from "./howItWorks";

import { landingSectionPath, signUpPath } from "@/src/routes";

export const closing = {
  id: "start",
  title: {
    lead: "Bring the ",
    accent: "next idea",
    trail: " to the canvas",
  },
  lead: "Describe it, watch it take shape, and keep going until it’s something you can hand to the team.",
  primaryCta: { label: "Start building for free", href: signUpPath() },
  secondaryCta: { label: "See how it works", href: landingSectionPath(howItWorks.id) },
} as const;
