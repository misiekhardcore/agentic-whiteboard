import { isRecord } from "@v2/contracts";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type InspectedPdf = {
  pages: number;
  pageTexts: string[];
  operatorCounts: number[];
  hasImage: boolean;
  info: Record<string, string>;
};

export async function inspectPdf(bytes: Uint8Array): Promise<InspectedPdf> {
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  const operatorCounts: number[] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    pageTexts.push(
      text.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" "),
    );
    const operators = await page.getOperatorList();
    operatorCounts.push(operators.fnArray.length);
  }

  const metadata = await pdf.getMetadata();
  const rawInfo: unknown = metadata.info;
  const record = isRecord(rawInfo) ? rawInfo : {};
  const info: Record<string, string> = {};
  for (const key of ["Title", "Author", "Creator", "Producer"]) {
    const value = record[key];
    if (typeof value === "string") info[key] = value;
  }

  await loadingTask.destroy();

  const source = Buffer.from(bytes).toString("latin1");

  return {
    pages: pageTexts.length,
    pageTexts,
    operatorCounts,
    hasImage: source.includes("/Subtype /Image"),
    info,
  };
}

export async function pdfBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const ONE_PIXEL_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

export function pngBytes(): ArrayBuffer {
  return ONE_PIXEL_PNG.slice().buffer;
}
