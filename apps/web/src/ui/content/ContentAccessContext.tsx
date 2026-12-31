"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import type { ContentAccess } from "./access";

const ContentAccessContext = createContext<ContentAccess | null>(null);

export function ContentAccessProvider({
  access,
  children,
}: {
  access: ContentAccess;
  children: ReactNode;
}) {
  return <ContentAccessContext.Provider value={access}>{children}</ContentAccessContext.Provider>;
}

export function useContentAccess(): ContentAccess {
  const access = useContext(ContentAccessContext);
  if (access === null) {
    throw new Error("useContentAccess must be used inside ContentAccessProvider");
  }

  return access;
}
