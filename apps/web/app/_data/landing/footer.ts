import { routes, signInPath, signUpPath } from "@/src/routes";

export const footer = {
  tagline:
    "An infinite canvas where you and your agents map ideas together, from the first sketch to the shipped plan.",
  columns: [
    {
      title: "Product",
      links: [
        { label: "How it works", href: "/#how-it-works" },
        { label: "The workspace", href: "/#surfaces" },
        { label: "Pricing", href: routes.pricing },
      ],
    },
    {
      title: "Get started",
      links: [
        { label: "Start for free", href: signUpPath() },
        { label: "Sign in", href: signInPath() },
        { label: "Workspaces", href: routes.workspaces },
      ],
    },
  ],
  note: "Early access",
  legal: "© 2026 WorkspAIce",
} as const;
