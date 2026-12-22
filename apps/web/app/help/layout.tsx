import type { ReactNode } from "react";

import { Providers } from "../providers";

import { requireActor } from "@/src/server/identity/actor";
import { ChangesSurface } from "@/src/ui/changes/ChangesSurface";

export default async function HelpLayout({ children }: { children: ReactNode }) {
  const session = await requireActor();

  return (
    <Providers>
      <ChangesSurface enabled={session !== null}>{children}</ChangesSurface>
    </Providers>
  );
}
