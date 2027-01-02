# Surface export: one capability per surface

Status: accepted
Date: 2027-01-01

## Context

Every paid plan advertised PDF export and the catalog carried a `pdfExport`
flag, but no surface, capability or renderer existed. The flag therefore
promised nothing. The document and the canvas have different content and
different rendering rules, and a person usually wants one of them, so one
workspace-wide export would couple two unrelated renderers and two content
sources.

The document PDF must work with no browser tab open and produce the same file
for unchanged content, so the server renders it from the stored snapshot. A
large document must not be read back whole just to be encoded, and the plan
gate must be enforced where every other rule lives — in the capability. The
canvas already sits beside a mounted tldraw editor, so its SVG comes from
tldraw's own exporter in the browser.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Two capabilities | `exportDocument` authorizes, gates, reads the document room snapshot and calls the PDF renderer; `exportCanvas` authorizes, gates and answers with the canvas file facts for the browser to render. There is no combined workspace export. | The two surfaces have separate content shapes and renderers, and a caller that may read one still needs its own capability and refusal. |
| Plan gate | `Plan.capabilities.pdfExport` is `false` on Free and `true` on Pro, Team and Enterprise. Both capabilities resolve the plan through `workspacePlanFor` (`planInEffect`) and refuse with the plan name and the `upgradePath` target when the flag is false. The refusal names PDF or SVG to match the surface. | The catalog stays the one source of plan facts, and the refusal names the plan and the route that changes it. The paid export flag covers both file formats. |
| Access | `authorizeExportRead` requires `workspace_read`; an outsider gets not-found, and the agent gets `AGENT_ANSWERS.export_document` or `export_canvas`. A failed document room snapshot or an unreadable document projection gets `unavailable`. | A surface the person cannot read is refused before anything renders, and the agent cannot hand back a file it never controls. |
| Rich document | `DocProjection.document` is an optional neutral node tree. The collab serializer keeps top-level order and element attrs, turns `Y.XmlText` deltas into marked runs, strips Yjs mark hash suffixes and keeps atom attrs such as `mediaId`. `blocks` remains the flat read model and the renderer falls back to it. | The export needs lists, tables, code blocks and image nodes the flat block text cannot represent, without changing the stored projection existing readers use. |
| Renderer port | `PdfExporterPort` lives on `CapabilityContext.exporter`; `apps/web` implements it with PDFKit for the document. The kernel never imports PDFKit, a response object or an app path. | The capability owns the gate and the document snapshot, while the app owns fonts, page layout and rendering. |
| Streaming | The document renderer returns PDFKit's `Readable` through `Readable.toWeb`. The block loop awaits a checkpoint while the readable buffer holds more than 64 KiB, so a long document renders a page at a time; cancelling the request destroys the document. | The route never buffers a 200-page PDF or returns base64 JSON, and cancelling stops the work. Deterministic ordering makes unchanged inputs produce the same page content. |
| Route | `GET /api/workspaces/:workspaceId/export/:surface` maps `document` and `canvas` to their capabilities. The document answers `application/pdf` with `attachment; filename=\"<workspace-slug>-document.pdf\"`, `cache-control: no-store` and `x-content-type-options: nosniff`. The canvas answers JSON with `filename`, `title` and `archived` for the browser renderer. Unknown surfaces answer 404 and refusals use `refusalHttp`. | The document is a server download under its chosen file name, the canvas gets only the facts the browser cannot derive, and both surfaces see the same refusal statuses as every other route. |
| Filename | `exportFilename` slugifies the workspace name, falls back to `workspace` when the slug is empty and appends `-document.pdf` or `-canvas.svg`. | The file is recognizable and safe in a `Content-Disposition` header. |
| Images | The document renderer reads `mediaImage` attrs and resolves bytes through `media_read` on the media row, drawing a placeholder when the file is missing or unreadable. The canvas export renders tldraw's live shapes in the browser, without a media lookup. | The document export cannot leak an image from another organization or fail the whole file for one missing picture, and the canvas export stays a pure client render. |
| Document layout | The A4 document contains the workspace title, an archived notice when archived, then headings, marked paragraphs, bullet and ordered lists, tables, code blocks, blockquotes, rules and images in reading order. PDF metadata names the workspace as title, the organization as author, and the shared brand constants as producer and creator; layout colours and heading sizes come from `BRAND_COLORS` and `BRAND_HEADING_SIZES`. | It reads like the editor renders it, the archived state is named in the file, and the file metadata follows the shared brand source. |
| Canvas layout | `export_canvas` gates the plan and answers with the file name, the workspace title and the archived flag. The open canvas asks tldraw's `editor.getSvgString` for the live shapes, adds an SVG `<title>` with the workspace title and the archived notice, and downloads it. | The canvas header sits beside a mounted tldraw editor, so tldraw's own exporter needs no DOM shim on the server. A plan refusal still comes from the capability, and the file keeps tldraw's shapes, labels, arrows and fonts. |
| Surface headers | `SurfaceExportMenu` renders in the document header and in a new canvas header. Each uses its own `Document menu` or `Canvas menu` trigger with `Export as PDF` or `Export as SVG`; the document menu component is not mounted on the canvas. For the canvas it passes the mounted editor's SVG render. While running it replaces the menu with progress and `Cancel`; a 403 refusal replaces it inline with the capability's message and an `Open Billing` link. | Each surface owns its export action, the render is cancellable, and the upgrade path appears where the action was instead of as a toast. |
| Editor tables | `TableKit` joins the document editor extensions so table nodes exist in the Yjs document and survive collaboration. | Without the table schema the editor would drop table content the export is expected to render. |

## Consequences

- A Free person or organization is refused with the plan name and its upgrade
  target; a paid plan streams the document PDF and the canvas SVG from either
  surface.
- The document PDF carries only document content, the canvas SVG only the open
  editor's shapes, and both name an archived workspace as archived.
- The document export route needs the document service and media storage to
  answer; missing room content or media renders as an unavailable surface or a
  placeholder rather than an error toast. The canvas route needs only the
  workspace and the plan, and the browser renders the SVG from its open editor.
- PDFKit is a web dependency; the capability kernel stays free of it and of the
  DOM. The document renderer tests parse the produced PDF bytes with
  `pdfjs-dist` to assert text order, page count, repeatability and streaming,
  and the export download tests assert the canvas title, archived naming,
  escaping and empty boards.
- The canvas SVG is rendered in the browser from the live shapes, so it needs an
  open canvas tab and reflects that editor's current content; the document PDF
  still renders from the stored snapshot with no tab open.
- A table can exist in a document and export, but the toolbar does not yet add
  table controls; the agent and collaboration carry table nodes.

## Deferred

- Combined workspace export that composes both files into one archive.
- Canvas image assets in exports; image shapes are not yet included.
- A canvas viewport crop or multi-page board export; this slice exports the
  whole open board as one SVG.
- Figure captions, PDF outlines/bookmarks and tagged-PDF accessibility data.
