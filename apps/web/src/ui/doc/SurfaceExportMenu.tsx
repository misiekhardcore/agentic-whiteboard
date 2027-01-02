"use client";

import { useEffect, useRef, useState } from "react";

import type { CanvasSvgRender } from "./canvas-svg";
import { downloadExport } from "./export-download";
import type { ExportSurface } from "./export-download";
import { SurfaceExportControl } from "./SurfaceExportControl";
import type { ExportViewState } from "./SurfaceExportControl";

export function SurfaceExportMenu({
  workspaceId,
  surface,
  renderSvg,
}: {
  workspaceId: string;
  surface: ExportSurface;
  renderSvg?: CanvasSvgRender;
}) {
  const [state, setState] = useState<ExportViewState>({ kind: "idle" });
  const active = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );

  async function run(): Promise<void> {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState({ kind: "exporting" });

    const outcome = await downloadExport({
      workspaceId,
      surface,
      signal: controller.signal,
      renderSvg,
    });

    if (active.current !== controller) return;
    active.current = null;

    if (outcome.state === "refused") {
      setState({ kind: "refused", message: outcome.message });
    } else if (outcome.state === "failed") {
      setState({ kind: "failed", message: outcome.message });
    } else {
      setState({ kind: "idle" });
    }
  }

  function cancel(): void {
    active.current?.abort();
    active.current = null;
    setState({ kind: "idle" });
  }

  return (
    <SurfaceExportControl
      surface={surface}
      state={state}
      onExport={() => {
        void run();
      }}
      onCancel={cancel}
    />
  );
}
