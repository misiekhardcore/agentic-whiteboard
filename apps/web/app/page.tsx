import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LandingPage } from "./_components/landing/landing-page";
import { homeMetadata } from "./metadata/homeMetadata";
import { Providers } from "./providers";

import { routes } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";

export const metadata: Metadata = homeMetadata;

export default async function RootPage() {
  if (await requireActor()) redirect(routes.dashboard);

  return (
    <Providers>
      <LandingPage />
    </Providers>
  );
}
