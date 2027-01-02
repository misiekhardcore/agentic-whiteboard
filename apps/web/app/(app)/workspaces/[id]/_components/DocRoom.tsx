"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { toast } from "@konopskidev/ui/components/sonner";
import { DOC_META_FIELD, DOC_REVISION_FIELD } from "@v2/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as Y from "yjs";

import { ConnectionLine } from "./ConnectionLine";
import type { ConnectionStatus } from "./ConnectionLine";
import { requestDocConnection } from "./doc-connection";
import type { DocConnection } from "./doc-connection";
import { DocSurface } from "./DocSurface";
import { DocToolbar } from "./DocToolbar";

import { apiClient, apiOutcome } from "@/src/api/client";
import { contentReadOnly } from "@/src/ui/content/access";
import { useContentAccess } from "@/src/ui/content/ContentAccessContext";
import { downloadDocument } from "@/src/ui/doc/document-download";
import { SurfaceExportMenu } from "@/src/ui/doc/SurfaceExportMenu";

export function DocRoom({
  initialConnection,
  documentName,
}: {
  initialConnection: DocConnection;
  documentName: string;
}) {
  const access = useContentAccess();
  const workspaceId = access.workspaceId;
  const ydoc = useMemo(() => new Y.Doc(), []);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [connectionReadOnly, setConnectionReadOnly] = useState(
    contentReadOnly(access) || initialConnection.readOnly,
  );
  const [revision, setRevision] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    const provider = new HocuspocusProvider({
      url: initialConnection.url,
      name: initialConnection.documentName,
      document: ydoc,
      token: async () => {
        const connection = await requestDocConnection(access);
        setConnectionReadOnly(connection.readOnly);
        return connection.token;
      },
      onStatus: ({ status: next }) => setStatus(next),
      onSynced: () => setSynced(true),
      onAuthenticationFailed: () => setStatus("disconnected"),
    });

    return () => {
      provider.destroy();
    };
  }, [access, initialConnection, ydoc]);

  useEffect(() => {
    const read = () => {
      const value = ydoc.getMap(DOC_META_FIELD).get(DOC_REVISION_FIELD);
      setRevision(typeof value === "number" ? value : 0);
    };

    ydoc.on("update", read);
    read();

    return () => {
      ydoc.off("update", read);
    };
  }, [ydoc]);

  const save = useCallback(async () => {
    setSaveState("saving");

    const outcome = await apiOutcome(
      () =>
        apiClient().api.doc[":workspaceId"].save.$post(
          { param: { workspaceId: encodeURIComponent(workspaceId) } },
          { init: { cache: "no-store" } },
        ),
      (body) =>
        typeof body === "object" &&
        body !== null &&
        "revision" in body &&
        typeof body.revision === "string"
          ? { revision: body.revision }
          : null,
      "The save was refused.",
    );

    if (!outcome.ok) {
      setSaveState("idle");
      toast.error(`The save of ${documentName} was refused.`, {
        id: `doc-save:${workspaceId}`,
        duration: Infinity,
      });
      return;
    }

    const number = /^rev-(\d+)$/.exec(outcome.revision)?.[1];
    const saved = number === undefined ? null : Number(number);
    setSavedRevision(saved);
    setSaveState("saved");
    if (saved !== null) {
      toast.success(`Saved ${documentName} · rev-${saved}.`, {
        id: `doc-save:${workspaceId}`,
      });
    }
  }, [documentName, workspaceId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;

      event.preventDefault();
      if (connectionReadOnly || status !== "connected") return;
      void save();
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [connectionReadOnly, save, status]);

  const statusRow = (
    <>
      <p className="doc-revision text-sm text-muted-foreground" data-testid="doc-revision">
        revision <span className="font-mono text-foreground">{revision ?? "—"}</span>
      </p>
      {saveState === "saving" && (
        <p className="text-sm text-muted-foreground" role="status">
          Saving…
        </p>
      )}
      {saveState === "saved" && savedRevision !== null && (
        <p className="text-sm text-muted-foreground" role="status">
          Saved · rev-{savedRevision}
        </p>
      )}
      <ConnectionLine
        status={status}
        readOnly={connectionReadOnly}
        shared={access.kind === "share"}
      />
      <SurfaceExportMenu
        surface="document"
        download={(signal) => downloadDocument({ workspaceId, signal })}
      />
    </>
  );

  if (!synced) {
    return (
      <div className="flex flex-col">
        <div className="doc-bar flex flex-col gap-2 border-b border-border bg-muted/40 px-3 py-2">
          <div className="doc-bar-status flex flex-wrap items-center justify-end gap-3">
            {statusRow}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <DocToolbar editor={null} readOnly={connectionReadOnly} />
          </div>
        </div>
        <div className="doc-editor flex-1" />
      </div>
    );
  }

  return (
    <DocSurface ydoc={ydoc} readOnly={connectionReadOnly}>
      {statusRow}
    </DocSurface>
  );
}
