"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { ReactNode } from "react";

import { ChangesProvider, useChangesDispatch } from "./ChangesProvider";
import { followsLiveChanges } from "./followsLiveChanges";
import { useChangeChannels } from "./useChangeChannels";

function LiveChanges({ enabled }: { enabled: boolean }) {
  const dispatch = useChangesDispatch();
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);

  useChangeChannels({ enabled, onKeys: dispatch, onSubscribed: refresh });

  useEffect(() => {
    if (!enabled) return;

    const onFocus = (): void => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled, router]);

  return null;
}

export function ChangesSurface({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <ChangesProvider>
      <LiveChanges enabled={followsLiveChanges(pathname)} />
      {children}
    </ChangesProvider>
  );
}
