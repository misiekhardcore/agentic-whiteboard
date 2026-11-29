import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LandingPage } from "./_components/landing/landing-page";
import { homeMetadata } from "./metadata/homeMetadata";

import { routes } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";

export const metadata: Metadata = homeMetadata;

/**
 * The public root. A signed-out visit renders the landing page; a signed-in
 * visit opens the workspaces index instead, because someone with an account
 * came to work, not to read the pitch.
 */
export default async function RootPage() {
  if (await requireActor()) redirect(routes.workspaces);

  return <LandingPage />;
}
