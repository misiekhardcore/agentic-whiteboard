"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { ReactNode } from "react";

import { useChangesDispatch } from "./ChangesProvider";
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

export function ChangesSurface({
  enabled = true,
  children,
}: {
  enabled?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <LiveChanges enabled={enabled} />
      {children}
    </>
  );
}
