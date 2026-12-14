import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { Providers } from "../providers";

import { routes } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { BrandLockup } from "@/src/ui/BrandLockup";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default async function AuthLayout({ children }: { children: ReactNode }) {
  if (await requireActor()) redirect(routes.home);

  return (
    <Providers>
      <main className="flex min-h-svh items-center justify-center overflow-y-auto bg-muted px-4 py-16">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex justify-center">
            <BrandLockup href="/" markClassName="size-7" textClassName="text-xl" />
          </div>
          {children}
        </div>
      </main>
    </Providers>
  );
}
