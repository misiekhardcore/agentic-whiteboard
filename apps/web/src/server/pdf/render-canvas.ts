import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { getAssetUrls } from "@tldraw/assets/selfHosted";
import type { CanvasExportInput } from "@v2/capabilities";
import type { CanvasBinding, CanvasShape } from "@v2/contracts";
import {
  canvasBindingName,
  canvasShapeName,
  isRecord,
  sortCanvasBindings,
  sortCanvasShapes,
} from "@v2/contracts";
import { Window } from "happy-dom";
import type {
  Editor,
  TLRichText,
  TLMeasureTextOpts,
  TLMeasuredTextSize,
  TLRecord,
  TLShape,
  TLUnknownBinding,
  TLUnknownShape,
} from "tldraw";

const MARGIN = 24;
const EMPTY_WIDTH = 480;
const EMPTY_HEIGHT = 140;

const RICH_TEXT_CSS = `
.tl-rich-text { tab-size: var(--tl-tab-size, 2); }
.tl-rich-text p { margin: 0; min-height: 1lh; }
.tl-rich-text ul, .tl-rich-text ol { text-align: left; margin: 0; padding-left: 1.625ch; list-style: revert; }
.tl-rich-text h1, .tl-rich-text h2, .tl-rich-text h3, .tl-rich-text h4, .tl-rich-text h5, .tl-rich-text h6 {
  margin-top: 5px;
  margin-bottom: 10px;
  line-height: var(--tl-rich-text-heading-line-height, 1.35);
}
.tl-rich-text a { color: var(--tl-color-primary); text-decoration: underline; }
.tl-rich-text code { font-family: var(--tl-font-mono); }
.tl-rich-text mark { background-color: #fddd00; color: currentColor; border-radius: 2px; }
.tl-container {
  --tl-color-primary: hsl(214, 84%, 56%);
  --tl-font-mono: 'tldraw_mono', monospace;
  --tl-tab-size: 2;
}
`;

const BINDING_DEFAULTS: Record<string, unknown> = {
  isPrecise: false,
  isExact: false,
  normalizedAnchor: { x: 0.5, y: 0.5 },
  snap: "none",
};

type TldrawModule = typeof import("tldraw");
type GlobalDescriptor = { key: string; descriptor: PropertyDescriptor | undefined };

let renderQueue: Promise<void> = Promise.resolve();
let tldrawModule: Promise<TldrawModule> | null = null;
let fontUrls: Record<string, string> | null = null;

function serialized<Value>(task: () => Promise<Value>): Promise<Value> {
  const run = renderQueue.then(task, task);
  renderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function loadTldraw(): Promise<TldrawModule> {
  tldrawModule ??= import("tldraw");
  return tldrawModule;
}

function assetPath(path: string): string {
  const candidates = [
    join(process.cwd(), "public", path),
    join(process.cwd(), "apps", "web", "public", path),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error(`Missing exported tldraw asset ${path}`);
  return found;
}

function fontAssetUrls(): Record<string, string> {
  if (fontUrls !== null) return fontUrls;

  fontUrls = Object.fromEntries(
    Object.entries(getAssetUrls({ baseUrl: "/tldraw" }).fonts).map(([key, path]) => [
      key,
      `data:font/woff2;base64,${readFileSync(assetPath(path)).toString("base64")}`,
    ]),
  );
  return fontUrls;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function textStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function measurementText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|li|div|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/\n+$/g, "");
}

function wrapLine(line: string, maxChars: number): string[] {
  if (line.length <= maxChars) return [line];

  const lines: string[] = [];
  let rest = line;
  while (rest.length > maxChars) {
    const cut = rest.lastIndexOf(" ", maxChars);
    const at = cut > 0 ? cut : maxChars;
    lines.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  lines.push(rest);
  return lines;
}

function measuredSvgText(html: string, opts: TLMeasureTextOpts): TLMeasuredTextSize {
  const text = measurementText(html);
  const charWidth = Math.max(1, opts.fontSize * 0.55);
  const maxChars =
    opts.maxWidth === null
      ? Number.POSITIVE_INFINITY
      : Math.max(1, Math.floor(opts.maxWidth / charWidth));
  const lines = text.split("\n").flatMap((line) => wrapLine(line, maxChars));
  const width = Math.max(0, ...lines.map((line) => line.length * charWidth));
  const height = lines.length * Math.round(opts.fontSize * opts.lineHeight);

  return { x: 0, y: 0, w: width, h: height, scrollWidth: 0 };
}

function unknownArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry: unknown) => entry);
}

function normalizeRichText(value: unknown, fallback: unknown): TLRichText {
  const source = value ?? fallback;
  if (isRecord(source)) {
    const content = unknownArray(source.content);
    const type = typeof source.type === "string" ? source.type : "doc";
    return { type, content };
  }
  return { type: "doc", content: [] };
}

function normalizeLinePoints(
  raw: unknown,
  fallback: unknown,
  tldraw: TldrawModule,
): Record<string, { id: string; index: string; x: number; y: number }> {
  let source: Record<string, unknown> = {};
  if (isRecord(raw)) source = raw;
  else if (isRecord(fallback)) source = fallback;
  const entries = Object.entries(source);
  const indices = tldraw.getIndices(entries.length);
  const points: Record<string, { id: string; index: string; x: number; y: number }> = {};

  entries.forEach(([key, value], position) => {
    if (!isRecord(value)) return;
    const x = typeof value.x === "number" ? value.x : 0;
    const y = typeof value.y === "number" ? value.y : 0;
    const id = typeof value.id === "string" ? value.id : key;
    const index = typeof value.index === "string" ? value.index : (indices[position] ?? "a1");
    points[key] = { id, index, x, y };
  });

  return points;
}

function normalizeDrawSegments(raw: unknown, fallback: unknown, tldraw: TldrawModule): unknown[] {
  let source: unknown[] = [];
  if (Array.isArray(raw)) source = unknownArray(raw);
  else if (Array.isArray(fallback)) source = unknownArray(fallback);

  return source.flatMap((segment): unknown[] => {
    if (!isRecord(segment)) return [];
    if (typeof segment.path === "string") return [segment];

    const points = Array.isArray(segment.points) ? segment.points : [];
    const vectors = points.flatMap((point): { x: number; y: number }[] => {
      if (!isRecord(point) || typeof point.x !== "number" || typeof point.y !== "number") return [];
      return [{ x: point.x, y: point.y }];
    });
    const type = segment.type === "straight" ? "straight" : "free";
    const path = tldraw.b64Vecs.encodePoints(vectors, 2);
    return [{ type, path, dim: 2 }];
  });
}

function normalizedProps(
  shape: CanvasShape,
  defaults: unknown,
  tldraw: TldrawModule,
): Record<string, unknown> {
  const defaultProps = isRecord(defaults) ? defaults : {};
  const props: Record<string, unknown> = Object.assign({}, defaultProps, shape.props);

  if ("richText" in props) {
    props.richText = normalizeRichText(shape.props.richText, { type: "doc", content: [] });
  }
  if (shape.type === "line") {
    props.points = normalizeLinePoints(shape.props.points, defaultProps.points, tldraw);
  }
  if (shape.type === "draw") {
    props.segments = normalizeDrawSegments(shape.props.segments, defaultProps.segments, tldraw);
  }

  return props;
}

function storedShape(
  shape: CanvasShape,
  editor: Editor,
  tldraw: TldrawModule,
  shapeTypes: ReadonlySet<string>,
): TLUnknownShape | null {
  if (!shapeTypes.has(shape.type)) return null;

  const util = editor.getShapeUtil(shape.type as TLShape["type"]);
  const props = normalizedProps(shape, util.getDefaultProps(), tldraw);

  return {
    id: tldraw.createShapeId(canvasShapeName(shape.id)),
    typeName: "shape",
    type: shape.type,
    x: shape.x,
    y: shape.y,
    rotation: shape.rotation,
    index: shape.index as TLUnknownShape["index"],
    parentId: shape.parentId as TLUnknownShape["parentId"],
    isLocked: shape.isLocked,
    opacity: shape.opacity,
    meta: shape.meta,
    props,
  };
}

function storedBinding(
  binding: CanvasBinding,
  tldraw: TldrawModule,
  shapeIds: ReadonlySet<string>,
): TLUnknownBinding | null {
  const fromId = tldraw.createShapeId(canvasShapeName(binding.fromId));
  const toId = tldraw.createShapeId(canvasShapeName(binding.toId));
  if (!shapeIds.has(fromId) || !shapeIds.has(toId)) return null;

  return {
    id: tldraw.createBindingId(canvasBindingName(binding.id)),
    typeName: "binding",
    type: binding.type,
    fromId,
    toId,
    meta: binding.meta,
    props: Object.assign({}, BINDING_DEFAULTS, binding.props),
  };
}

function composeSvg(
  input: CanvasExportInput,
  canvasSvg: string | null,
  canvasWidth: number,
  canvasHeight: number,
): string {
  const contentWidth = canvasSvg === null ? EMPTY_WIDTH : Math.max(1, Math.ceil(canvasWidth));
  const contentHeight = canvasSvg === null ? EMPTY_HEIGHT : Math.max(1, Math.ceil(canvasHeight));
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

async function renderWithTldraw(input: CanvasExportInput): Promise<string> {
  const tldraw = await loadTldraw();
  const win = new Window({ url: "http://localhost/" });
  const globals: Record<string, unknown> = {
    window: win,
    document: win.document,
    navigator: win.navigator,
    location: win.location,
    history: win.history,
    screen: win.screen,
    HTMLElement: win.HTMLElement,
    HTMLDivElement: win.HTMLDivElement,
    Element: win.Element,
    Node: win.Node,
    Text: win.Text,
    DocumentFragment: win.DocumentFragment,
    SVGElement: win.SVGElement,
    SVGSVGElement: win.SVGSVGElement,
    XMLSerializer: win.XMLSerializer,
    DOMParser: win.DOMParser,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
    KeyboardEvent: win.KeyboardEvent,
    CustomEvent: win.CustomEvent,
    PointerEvent: win.PointerEvent,
    MutationObserver: win.MutationObserver,
    ResizeObserver: win.ResizeObserver,
    FontFace: class ExportFontFace {
      family: string;
      source: string;
      status = "loaded";
      constructor(family: string, source: string, descriptors?: Record<string, unknown>) {
        this.family = family;
        this.source = source;
        if (descriptors !== undefined) Object.assign(this, descriptors);
      }
      load(): Promise<this> {
        return Promise.resolve(this);
      }
    },
    Image: win.Image,
    Blob: win.Blob,
    FileReader: win.FileReader,
    customElements: win.customElements,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    devicePixelRatio: 1,
    ShadowRoot: win.ShadowRoot,
    HTMLSlotElement: win.HTMLSlotElement,
    HTMLImageElement: win.HTMLImageElement,
    HTMLVideoElement: win.HTMLVideoElement,
    HTMLCanvasElement: win.HTMLCanvasElement,
    HTMLStyleElement: win.HTMLStyleElement,
    CSSStyleSheet: win.CSSStyleSheet,
    Range: win.Range,
    NodeFilter: win.NodeFilter,
    DOMRect: win.DOMRect,
    DOMMatrix: win.DOMMatrix,
  };

  const saved: GlobalDescriptor[] = [];
  for (const [key, value] of Object.entries(globals)) {
    saved.push({ key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) });
    try {
      Reflect.set(globalThis, key, value);
    } catch {
      Reflect.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    }
  }

  let editor: Editor | null = null;
  try {
    Reflect.set(win.document, "fonts", new Set());
    if (typeof Reflect.get(win, "CSSImportRule") !== "function") {
      Object.defineProperty(win, "CSSImportRule", {
        value: class CSSImportRule {},
        configurable: true,
      });
    }
    const style = win.document.createElement("style");
    style.textContent = RICH_TEXT_CSS;
    win.document.head.appendChild(style);
    Object.defineProperty(win.HTMLIFrameElement.prototype, "contentDocument", {
      get() {
        return win.document;
      },
      configurable: true,
    });
    Object.defineProperty(win.HTMLIFrameElement.prototype, "contentWindow", {
      get() {
        return win;
      },
      configurable: true,
    });

    const shapeUtils = [...tldraw.defaultShapeUtils];
    const bindingUtils = [...tldraw.defaultBindingUtils];
    const store = tldraw.createTLStore({ shapeUtils, bindingUtils });
    const activeEditor = new tldraw.Editor({
      shapeUtils,
      bindingUtils,
      tools: [],
      store,
      getContainer: () => document.body,
      fontAssetUrls: fontAssetUrls(),
      options: {
        text: {
          addFontsFromNode: tldraw.defaultAddFontsFromNode,
          tipTapConfig: { extensions: tldraw.tipTapDefaultExtensions },
        },
      },
    });
    editor = activeEditor;

    activeEditor.fonts.loadRequiredFontsForCurrentPage = () => Promise.resolve();
    activeEditor.textMeasure.measureHtml = measuredSvgText;

    const shapeTypes = new Set(shapeUtils.map((util) => util.type));
    const shapes = sortCanvasShapes(input.canvas.shapes)
      .map((shape) => storedShape(shape, activeEditor, tldraw, shapeTypes))
      .filter((shape): shape is TLUnknownShape => shape !== null);
    const shapeIds = new Set<string>(shapes.map((shape) => shape.id));
    const bindings = sortCanvasBindings(input.canvas.bindings)
      .map((binding) => storedBinding(binding, tldraw, shapeIds))
      .filter((binding): binding is TLUnknownBinding => binding !== null);

    activeEditor.store.put([...shapes, ...bindings] as TLRecord[]);
    const result = await activeEditor.getSvgString([]);
    if (result === undefined) return composeSvg(input, null, 0, 0);

    return composeSvg(
      input,
      result.svg.replaceAll(/export_[A-Za-z0-9]+_[rR]_[A-Za-z0-9]+_/g, "export_"),
      result.width,
      result.height,
    );
  } finally {
    for (let tick = 0; tick < 3; tick++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    editor?.dispose();
    await win.happyDOM.close();
    for (const { key, descriptor } of saved.reverse()) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, key);
      else Reflect.defineProperty(globalThis, key, descriptor);
    }
  }
}

export function renderCanvasSvg(input: CanvasExportInput): Promise<ReadableStream<Uint8Array>> {
  if (input.canvas.shapes.length === 0) {
    return Promise.resolve(textStream(composeSvg(input, null, 0, 0)));
  }

  return serialized(async () => textStream(await renderWithTldraw(input)));
}
