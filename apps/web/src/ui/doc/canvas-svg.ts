export type CanvasSvg = {
  svg: string;
  width: number;
  height: number;
};

export type CanvasSvgRender = () => Promise<CanvasSvg | null>;

const MARGIN = 24;
const EMPTY_WIDTH = 480;
const EMPTY_HEIGHT = 140;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function composeCanvasSvg(input: {
  title: string;
  archived: boolean;
  canvas: CanvasSvg | null;
}): string {
  const canvasSvg =
    input.canvas === null
      ? null
      : input.canvas.svg.replaceAll(/export_[A-Za-z0-9]+_[rR]_[A-Za-z0-9]+_/g, "export_");
  const contentWidth =
    canvasSvg === null ? EMPTY_WIDTH : Math.max(1, Math.ceil(input.canvas?.width ?? 0));
  const contentHeight =
    canvasSvg === null ? EMPTY_HEIGHT : Math.max(1, Math.ceil(input.canvas?.height ?? 0));
  const titleWidth = Math.ceil(input.title.length * 10.5) + MARGIN * 2;
  const width = Math.max(contentWidth + MARGIN * 2, titleWidth);
  const contentTop = input.archived ? 78 : 60;
  const height = contentTop + contentHeight + MARGIN;
  const archived = input.archived
    ? `<text x="${MARGIN}" y="47" font-family="Helvetica, Arial, sans-serif" font-size="10" font-weight="700" fill="#b42318">Archived — read-only copy</text>`
    : "";
  const metaY = input.archived ? 64 : 47;
  const embedded =
    canvasSvg === null
      ? `<rect x="${MARGIN}" y="${contentTop}" width="${contentWidth}" height="${contentHeight}" fill="none" stroke="#d1d5db"/>`
      : `<g transform="translate(${MARGIN}, ${contentTop})">${canvasSvg}</g>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${MARGIN}" y="28" font-family="Helvetica, Arial, sans-serif" font-size="18" font-weight="700" fill="#111827">${escapeXml(input.title)}</text>`,
    archived,
    `<text x="${MARGIN}" y="${metaY}" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="#4b5563">Canvas</text>`,
    embedded,
    `</svg>`,
  ].join("");
}
