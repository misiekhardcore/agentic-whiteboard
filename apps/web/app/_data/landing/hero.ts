import { signUpPath } from "@/src/routes";

/** Hero copy: the first screen of `/`. */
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
    href: "#how-it-works",
  },
} as const;
