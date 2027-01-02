import type { PdfExporterPort } from "@v2/capabilities";

import { renderDocumentPdf } from "./render-document";

export const surfaceExporter: PdfExporterPort = {
  document: renderDocumentPdf,
};
