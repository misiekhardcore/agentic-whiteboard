"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { ReactNode } from "react";

import { useChangesDispatch } from "./ChangesProvider";
import { useChangeChannels } from "./useChangeChannels";

function LiveChanges() {
  const dispatch = useChangesDispatch();
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);

  useChangeChannels({ enabled: true, onKeys: dispatch, onSubscribed: refresh });

  useEffect(() => {
    const onFocus = (): void => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [router]);

  return null;
}

export function ChangesSurface({ children }: { children: ReactNode }) {
  return (
    <>
      <LiveChanges />
      {children}
    </>
  );
}
