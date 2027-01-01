import type { PdfExporterPort } from "@v2/capabilities";

import { renderCanvasPdf } from "./render-canvas";
import { renderDocumentPdf } from "./render-document";

export const pdfExporter: PdfExporterPort = {
  document: (input) => Promise.resolve(renderDocumentPdf(input)),
  canvas: (input) => Promise.resolve(renderCanvasPdf(input)),
};
