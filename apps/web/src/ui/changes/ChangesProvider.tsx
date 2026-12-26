"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

type ChangeHandler = () => void;

type ChangesRegistry = {
  register: (key: string, handler: ChangeHandler) => () => void;
  dispatch: (keys: readonly string[]) => void;
};

const ChangesContext = createContext<ChangesRegistry | null>(null);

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

export function useOptionalChangesDispatch(): ((keys: readonly string[]) => void) | null {
  return useContext(ChangesContext)?.dispatch ?? null;
}

export function useChangesDispatch(): (keys: readonly string[]) => void {
  const dispatch = useOptionalChangesDispatch();
  if (dispatch === null) {
    throw new Error("useChangesDispatch must be used inside ChangesProvider");
  }
  return dispatch;
}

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

export function useLiveData<T>(
  keys: readonly string[],
  fetcher: () => Promise<T | null>,
  deps: readonly unknown[] = [],
  options?: { initial?: boolean },
): { data: T | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const request = useRef(0);
  const initial = options?.initial ?? true;

  const reload = useCallback(() => {
    const id = ++request.current;
    void fetcher().then((next) => {
      if (request.current !== id) return;
      if (next !== null) setData(next);
    });
  }, [fetcher]);

  useEffect(() => {
    if (!initial) return;
    const id = ++request.current;
    void fetcher().then((next) => {
      if (request.current !== id) return;
      if (next !== null) setData(next);
    });
    return () => {
      request.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, fetcher, ...deps]);

  useDataChanges(keys, reload);

  return { data, reload };
}

export function RefreshOnChanges({ keys }: { keys: readonly string[] }) {
  useDataChanges(keys);
  return null;
}
