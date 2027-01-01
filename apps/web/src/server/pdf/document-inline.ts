import type { DocNode } from "@v2/contracts";

import type { PdfDoc } from "./pdf-stream";

export type InlineRun = {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
};

export const INK = "#111827";
export const MUTED = "#4b5563";

function isMarked(node: DocNode, mark: string): boolean {
  return node.marks?.some((entry) => entry.type === mark) ?? false;
}

export function inlineRuns(node: DocNode): InlineRun[] {
  if (node.type === "text") {
    return [
      {
        text: node.text ?? "",
        bold: isMarked(node, "bold"),
        italic: isMarked(node, "italic"),
        code: isMarked(node, "code"),
      },
    ];
  }

  if (node.type === "hardBreak") return [{ text: "\n", bold: false, italic: false, code: false }];

  if (node.content === undefined) return [];

  return node.content.flatMap(inlineRuns);
}

export function plainText(node: DocNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (node.content === undefined) return "";
  return node.content.map(plainText).join("");
}

export function blockText(node: DocNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.content === undefined) return "";

  return node.content
    .map((child) =>
      child.type === "paragraph" || child.type === "heading" ? plainText(child) : blockText(child),
    )
    .filter((part) => part.length > 0)
    .join(" ");
}

export function fontFor(run: Pick<InlineRun, "bold" | "italic" | "code">): string {
  if (run.code) {
    if (run.bold) return "Courier-Bold";
    if (run.italic) return "Courier-Oblique";
    return "Courier";
  }
  if (run.bold && run.italic) return "Helvetica-BoldOblique";
  if (run.bold) return "Helvetica-Bold";
  if (run.italic) return "Helvetica-Oblique";
  return "Helvetica";
}

export function drawInline(
  doc: PdfDoc,
  runs: readonly InlineRun[],
  options: { size: number; indent?: number; prefix?: string; width?: number } = { size: 11 },
): void {
  const visible = runs.filter((run) => run.text.length > 0);
  if (visible.length === 0) {
    doc.moveDown(0.4);
    return;
  }

  doc.fontSize(options.size).fillColor(INK);
  const all =
    options.prefix === undefined
      ? visible
      : [{ text: options.prefix, bold: false, italic: false, code: false }, ...visible];

  all.forEach((run, index) => {
    doc.font(fontFor(run));
    const last = index === all.length - 1;
    const first = index === 0;
    const textOptions: {
      continued: boolean;
      lineGap: number;
      indent?: number;
      width?: number;
    } = { continued: !last, lineGap: 2 };
    if (first && options.indent !== undefined) textOptions.indent = options.indent;
    if (options.width !== undefined) textOptions.width = options.width;
    doc.text(run.text, textOptions);
  });
}
