import type { PdfDocumentInput } from "@v2/capabilities";
import type { DocBlock, DocNode, DocProjection } from "@v2/contracts";

import { blockText, drawInline, INK, inlineRuns, MUTED } from "./document-inline";
import { renderPdf } from "./pdf-stream";
import type { PdfDoc } from "./pdf-stream";

const HEADING_SIZES: Record<number, number> = { 1: 20, 2: 16, 3: 14, 4: 12.5, 5: 12, 6: 11 };

function contentWidth(doc: PdfDoc): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function nodesOf(projection: DocProjection): DocNode[] {
  if (projection.document !== undefined) return projection.document;

  return projection.blocks.map((block: DocBlock): DocNode => {
    if (block.kind === "heading") {
      return {
        type: "heading",
        attrs: { level: block.level ?? 2 },
        content: [{ type: "text", text: block.text }],
      };
    }
    return { type: "paragraph", content: [{ type: "text", text: block.text }] };
  });
}

function drawTitle(doc: PdfDoc, input: PdfDocumentInput): void {
  doc.font("Helvetica-Bold").fontSize(22).fillColor(INK).text(input.title);
  if (input.archived) {
    doc.moveDown(0.2);
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#b42318").text("Archived — read-only copy");
  }
  doc.moveDown(1);
}

function drawTable(doc: PdfDoc, node: DocNode): void {
  const rows = (node.content ?? []).filter((child) => child.type === "tableRow");
  const columns = Math.max(1, ...rows.map((row) => (row.content ?? []).length));
  const width = contentWidth(doc);
  const columnWidth = width / columns;
  const left = doc.page.margins.left;

  for (const row of rows) {
    const cells = row.content ?? [];
    const texts = cells.map(blockText);
    const heights = texts.map((text) => doc.heightOfString(text, { width: columnWidth - 12 }) + 10);
    const rowHeight = Math.max(18, ...heights) + 2;
    const bottom = doc.page.height - doc.page.margins.bottom;

    if (doc.y + rowHeight > bottom) {
      doc.addPage();
    }

    const top = doc.y;
    cells.forEach((cell, index) => {
      const x = left + index * columnWidth;
      const header = cell.type === "tableHeader";
      doc.rect(x, top, columnWidth, rowHeight).lineWidth(0.5).strokeColor("#9ca3af").stroke();
      doc
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .fontSize(10)
        .fillColor(INK)
        .text(texts[index] ?? "", x + 6, top + 5, { width: columnWidth - 12, lineGap: 1 });
    });
    doc.x = left;
    doc.y = top + rowHeight;
  }

  doc.x = left;
  doc.moveDown(0.8);
}

function drawCodeBlock(doc: PdfDoc, node: DocNode): void {
  const code = blockText(node);
  const width = contentWidth(doc);
  const left = doc.page.margins.left;
  const innerWidth = width - 16;
  const height = doc.heightOfString(code, { width: innerWidth, lineGap: 1 }) + 16;
  const bottom = doc.page.height - doc.page.margins.bottom;

  if (doc.y + height > bottom) doc.addPage();

  const top = doc.y;
  if (height < bottom - doc.page.margins.top) {
    doc.rect(left, top, width, height).fill("#f3f4f6");
    doc
      .font("Courier")
      .fontSize(9.5)
      .fillColor(INK)
      .text(code, left + 8, top + 8, { width: innerWidth, lineGap: 1 });
    doc.x = left;
    doc.y = top + height;
  } else {
    doc.font("Courier").fontSize(9.5).fillColor(INK).text(code, { lineGap: 1 });
  }
  doc.moveDown(0.8);
}

function drawList(doc: PdfDoc, node: DocNode, ordered: boolean): void {
  const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
  const items = (node.content ?? []).filter((child) => child.type === "listItem");

  items.forEach((item, index) => {
    const paragraph = item.content?.find((child) => child.type === "paragraph");
    if (paragraph === undefined) return;
    const prefix = ordered ? `${start + index}. ` : "• ";
    drawInline(doc, inlineRuns(paragraph), { size: 11, indent: 18, prefix });
    doc.moveDown(0.2);
  });
  doc.moveDown(0.4);
}

function drawBlock(doc: PdfDoc, node: DocNode): void {
  switch (node.type) {
    case "heading": {
      const level = typeof node.attrs?.level === "number" ? node.attrs.level : 2;
      const size = HEADING_SIZES[level] ?? 12;
      doc.x = doc.page.margins.left;
      doc.moveDown(level === 1 ? 0.4 : 0.8);
      doc.font("Helvetica-Bold").fontSize(size).fillColor(INK).text(blockText(node));
      doc.moveDown(0.4);
      return;
    }
    case "paragraph": {
      doc.x = doc.page.margins.left;
      drawInline(doc, inlineRuns(node), { size: 11 });
      doc.moveDown(0.6);
      return;
    }
    case "bulletList":
      drawList(doc, node, false);
      return;
    case "orderedList":
      drawList(doc, node, true);
      return;
    case "codeBlock":
      drawCodeBlock(doc, node);
      return;
    case "blockquote": {
      doc.save();
      doc.x = doc.page.margins.left + 16;
      doc.font("Helvetica-Oblique").fontSize(11).fillColor(MUTED).text(blockText(node));
      doc.restore();
      doc.moveDown(0.6);
      return;
    }
    case "table":
      drawTable(doc, node);
      return;
    case "horizontalRule": {
      const y = doc.y + 6;
      doc
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.width - doc.page.margins.right, y)
        .lineWidth(0.8)
        .strokeColor("#9ca3af")
        .stroke();
      doc.y = y + 10;
      doc.x = doc.page.margins.left;
      return;
    }
    default: {
      const text = blockText(node);
      if (text.length === 0) return;
      doc.x = doc.page.margins.left;
      doc.font("Helvetica").fontSize(11).fillColor(INK).text(text);
      doc.moveDown(0.6);
    }
  }
}

function imageMediaId(node: DocNode): string | null {
  if (typeof node.attrs?.mediaId === "string" && node.attrs.mediaId.length > 0) {
    return node.attrs.mediaId;
  }
  const src = node.attrs?.src;
  if (typeof src !== "string") return null;
  const match = /\/api\/media\/([^/?#]+)/.exec(src);
  return match?.[1] === undefined ? null : decodeURIComponent(match[1]);
}

async function drawImage(doc: PdfDoc, node: DocNode, input: PdfDocumentInput): Promise<void> {
  const alt =
    typeof node.attrs?.alt === "string" && node.attrs.alt.length > 0 ? node.attrs.alt : "image";
  const mediaId = imageMediaId(node);
  const state = node.attrs?.state;
  const image =
    mediaId === null || (state !== undefined && state !== "ready")
      ? null
      : await input.loadImage(mediaId).catch(() => null);

  doc.x = doc.page.margins.left;
  if (image !== null) {
    try {
      doc.image(Buffer.from(image.bytes), { fit: [contentWidth(doc), 360] });
      doc.x = doc.page.margins.left;
      doc.moveDown(0.4);
    } catch {
      doc
        .font("Helvetica-Oblique")
        .fontSize(10)
        .fillColor(MUTED)
        .text(`[Image unavailable: ${alt}]`);
    }
  } else {
    doc.font("Helvetica-Oblique").fontSize(10).fillColor(MUTED).text(`[Image unavailable: ${alt}]`);
  }

  doc.moveDown(0.6);
}

export function renderDocumentPdf(input: PdfDocumentInput): ReadableStream<Uint8Array> {
  const nodes = nodesOf(input.document);

  return renderPdf(
    {
      size: "A4",
      margins: { top: 56, bottom: 56, left: 56, right: 56 },
      bufferPages: false,
      info: { Title: input.title },
    },
    async (doc, checkpoint) => {
      drawTitle(doc, input);

      for (const node of nodes) {
        if (node.type === "mediaImage") await drawImage(doc, node, input);
        else drawBlock(doc, node);
        if (!(await checkpoint())) return;
      }
    },
  );
}
