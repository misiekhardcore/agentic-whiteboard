import { AgentEditMock } from "./agent-edit-mock";
import { CanvasMock } from "./canvas-mock";
import { DocMock } from "./doc-mock";

import type { SurfaceId } from "@/app/_data/landing";

export function SurfaceMock({ surface }: { surface: SurfaceId }) {
  switch (surface) {
    case "canvas":
      return <CanvasMock />;
    case "docs":
      return <DocMock />;
    case "agent":
      return <AgentEditMock />;
  }
}
