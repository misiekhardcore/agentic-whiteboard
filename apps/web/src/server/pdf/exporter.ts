import type { SurfaceExporterPort } from "@v2/capabilities";

import { renderCanvasSvg } from "./render-canvas";
import { renderDocumentPdf } from "./render-document";

export const surfaceExporter: SurfaceExporterPort = {
  document: renderDocumentPdf,
  canvas: renderCanvasSvg,
};
