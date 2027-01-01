import { Badge } from "@konopskidev/ui/components/badge";

export type DocConnectionStatus = "connecting" | "connected" | "disconnected";

export function DocConnectionLine({
  status,
  readOnly,
  shared = false,
}: {
  status: DocConnectionStatus;
  readOnly: boolean;
  shared?: boolean;
}) {
  if (readOnly) {
    return (
      <Badge variant="outline" role="status" className="doc-status read-only text-muted-foreground">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground" />
        {shared ? "Read-only — shared view" : "Read-only — this workspace is archived"}
      </Badge>
    );
  }

  if (status === "connected") {
    return (
      <Badge
        variant="outline"
        role="status"
        className="doc-status live border-success/30 bg-success/10 text-success"
      >
        <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
        Live
      </Badge>
    );
  }

  return (
    <Badge variant="outline" role="status" className="doc-status pending text-muted-foreground">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground" />
      {status === "connecting" ? "Connecting…" : "Reconnecting…"}
    </Badge>
  );
}
