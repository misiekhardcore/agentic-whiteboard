import { Readable } from "node:stream";

import PDFDocument from "pdfkit";

export type PdfDoc = PDFKit.PDFDocument;

export type PdfCheckpoint = () => Promise<boolean>;

const FIXED_DATE = new Date(0);
const BUFFER_LIMIT = 64 * 1024;

export function renderPdf(
  options: PDFKit.PDFDocumentOptions,
  draw: (doc: PdfDoc, checkpoint: PdfCheckpoint) => Promise<void>,
): ReadableStream<Uint8Array> {
  const doc = new PDFDocument({
    ...options,
    info: {
      Producer: "WorkspAIce",
      Creator: "WorkspAIce",
      CreationDate: FIXED_DATE,
      ModDate: FIXED_DATE,
      ...options.info,
    },
  });

  const checkpoint: PdfCheckpoint = async () => {
    while (!doc.destroyed && doc.readableLength > BUFFER_LIMIT) {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
    return !doc.destroyed;
  };

  const stream = Readable.toWeb(doc) as ReadableStream<Uint8Array>;

  void (async () => {
    try {
      await draw(doc, checkpoint);
      if (!doc.destroyed) doc.end();
    } catch (error) {
      doc.destroy(error instanceof Error ? error : new Error(String(error)));
    }
  })();

  return stream;
}
