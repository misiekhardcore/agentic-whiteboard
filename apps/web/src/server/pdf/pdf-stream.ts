import PDFDocument from "pdfkit";

export type PdfDoc = PDFKit.PDFDocument;

export type PdfCheckpoint = () => Promise<boolean>;

const FIXED_DATE = new Date(0);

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

  let waiter: (() => void) | null = null;
  let paused = false;
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      doc.on("data", (chunk: Uint8Array) => {
        if (cancelled) return;
        controller.enqueue(new Uint8Array(chunk));
        if ((controller.desiredSize ?? 1) <= 0) {
          paused = true;
          doc.pause();
        }
      });
      doc.on("end", () => {
        if (!cancelled) controller.close();
      });
      doc.on("error", (error: unknown) => {
        if (!cancelled) controller.error(error);
      });
    },
    pull() {
      if (!paused) return;
      paused = false;
      doc.resume();
      const wake = waiter;
      waiter = null;
      wake?.();
    },
    cancel() {
      cancelled = true;
      const wake = waiter;
      waiter = null;
      wake?.();
      doc.destroy();
    },
  });

  const checkpoint: PdfCheckpoint = () => {
    if (cancelled) return Promise.resolve(false);
    if (!paused) return Promise.resolve(true);

    return new Promise<boolean>((resolve) => {
      waiter = () => resolve(!cancelled);
    });
  };

  void (async () => {
    try {
      await draw(doc, checkpoint);
      if (!cancelled) doc.end();
    } catch (error) {
      if (!cancelled) {
        doc.destroy(error instanceof Error ? error : new Error(String(error)));
      }
    }
  })();

  return stream;
}
