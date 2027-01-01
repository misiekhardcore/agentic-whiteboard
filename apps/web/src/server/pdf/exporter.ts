import type { PdfExporterPort } from "@v2/capabilities";

import { renderCanvasPdf } from "./render-canvas";
import { renderDocumentPdf } from "./render-document";

export const pdfExporter: PdfExporterPort = {
  document: renderDocumentPdf,
  canvas: renderCanvasPdf,
};
