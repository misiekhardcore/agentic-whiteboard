"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { ReactNode } from "react";

import { ChangesProvider, useChangesDispatch } from "./ChangesProvider";
import { followsLiveChanges } from "./followsLiveChanges";
import { useChangeChannels } from "./useChangeChannels";

/** The socket and its edges, mounted only where a page asked for changes. */
function LiveChanges({ enabled }: { enabled: boolean }) {
  const dispatch = useChangesDispatch();
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);

  useChangeChannels({ enabled, onKeys: dispatch, onReconnect: refresh });

  // A laptop sleeps, a tab is backgrounded, a socket reconnects: re-reading on
  // focus is what makes a missed event cost freshness instead of correctness.
  useEffect(() => {
    if (!enabled) return;

    const onFocus = (): void => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled, router]);

  return null;
}

/**
 * Wraps the signed-in pages with the change registry. It lives in the shell's
 * layout, so navigating from a gated page to another keeps one provider and the
 * page gate only mounts or unmounts the socket.
 */
export function ChangesSurface({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <ChangesProvider>
      <LiveChanges enabled={followsLiveChanges(pathname)} />
      {children}
    </ChangesProvider>
  );
}
