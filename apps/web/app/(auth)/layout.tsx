import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { routes } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default async function AuthLayout({ children }: { children: ReactNode }) {
  if (await requireActor()) redirect(routes.home);

  return (
    <main className="flex min-h-svh items-center justify-center overflow-y-auto bg-muted px-4 py-16">
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
