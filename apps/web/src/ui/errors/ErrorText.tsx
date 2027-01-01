"use client";

import { AlertCircle } from "lucide-react";

export function ErrorText({ children }: { children: string | null | undefined }) {
  if (children === null || children === undefined || children === "") return null;

  return (
    <p className="text-sm text-destructive" role="alert">
      <AlertCircle className="mr-1 inline size-4 align-text-bottom" />
      {children}
    </p>
  );
}
