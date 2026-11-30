"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";

type ChangeHandler = () => void;

type ChangesRegistry = {
  register: (key: string, handler: ChangeHandler) => () => void;
  dispatch: (keys: readonly string[]) => void;
};

const ChangesContext = createContext<ChangesRegistry | null>(null);

/**
 * Routes broadcast keys to the components that named them. The default reaction
 * is `router.refresh()`, so there is no second copy of server data on the
 * client: a component only says which datasets it shows.
 */
export function ChangesProvider({ children }: { children: ReactNode }) {
  const handlers = useRef(new Map<string, Set<ChangeHandler>>());

  const registry = useMemo<ChangesRegistry>(
    () => ({
      register: (key, handler) => {
        const registered = handlers.current.get(key) ?? new Set<ChangeHandler>();
        registered.add(handler);
        handlers.current.set(key, registered);

        return () => {
          registered.delete(handler);
          if (registered.size === 0) handlers.current.delete(key);
        };
      },

      dispatch: (keys) => {
        // One re-read per handler, however many of its keys arrived together.
        const reacting = new Set<ChangeHandler>();
        for (const key of keys) {
          for (const handler of handlers.current.get(key) ?? []) reacting.add(handler);
        }
        for (const handler of reacting) handler();
      },
    }),
    [],
  );

  return <ChangesContext.Provider value={registry}>{children}</ChangesContext.Provider>;
}

/** The socket's way in: the same dispatch the provider gives a component. */
export function useChangesDispatch(): (keys: readonly string[]) => void {
  const registry = useContext(ChangesContext);
  if (registry === null) {
    throw new Error("useChangesDispatch must be used inside ChangesProvider");
  }
  return registry.dispatch;
}

/**
 * Registers a reaction to one or more datasets. Without an `onChange` the
 * reaction is the route refresh, which re-reads through the page's own
 * authorization instead of patching a client copy.
 */
export function useDataChanges(keys: readonly string[], onChange?: ChangeHandler): void {
  const registry = useContext(ChangesContext);
  const router = useRouter();
  const signature = keys.join("|");

  useEffect(() => {
    if (registry === null) return;

    const handler = onChange ?? (() => router.refresh());
    const unregister = signature
      .split("|")
      .filter((key) => key.length > 0)
      .map((key) => registry.register(key, handler));

    return () => {
      for (const off of unregister) off();
    };
  }, [registry, router, signature, onChange]);
}

/** States the datasets a page shows; the page itself stays a server component. */
export function RefreshOnChanges({ keys }: { keys: readonly string[] }) {
  useDataChanges(keys);
  return null;
}
