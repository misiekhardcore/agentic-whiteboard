"use client";

import { createContext, useContext, useMemo } from "react";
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
  const kind = access.kind;
  const workspaceId = access.workspaceId;
  const shareToken = access.kind === "share" ? access.token : "";
  const permission = access.kind === "workspace" ? access.permission : "view";
  const archived = access.kind === "workspace" && access.archived;
  const value = useMemo<ContentAccess>(() => {
    if (kind === "share") return { kind, workspaceId, token: shareToken };
    return { kind, workspaceId, permission, archived };
  }, [archived, kind, permission, shareToken, workspaceId]);

  return <ContentAccessContext.Provider value={value}>{children}</ContentAccessContext.Provider>;
}

export function useContentAccess(): ContentAccess {
  const access = useContext(ContentAccessContext);
  if (access === null) {
    throw new Error("useContentAccess must be used inside ContentAccessProvider");
  }

  return access;
}
