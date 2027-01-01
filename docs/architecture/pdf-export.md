# Surface export: one capability per surface, rendered on the server

Status: accepted
Date: 2027-01-01

## Context

Every paid plan advertised PDF export and the catalog carried a `pdfExport`
flag, but no surface, capability or renderer existed. The flag therefore
promised nothing. The document and the canvas have different stored content and
different rendering rules, and a person usually wants one of them, so one
workspace-wide export would couple two unrelated renderers and two room reads.

The export must also work with no browser tab open and produce the same file
for unchanged content, so the browser cannot be the renderer. A large document
must not be read back whole just to be encoded, and the plan gate must be
enforced where every other rule lives — in the capability.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Two capabilities | `exportDocument` and `exportCanvas` each authorize, gate, read one room snapshot and call one renderer method. There is no combined workspace export. | The two surfaces have separate content shapes, rooms and renderers, and a caller that may read one still needs its own capability and refusal. |
| Plan gate | `Plan.capabilities.pdfExport` is `false` on Free and `true` on Pro, Team and Enterprise. Both capabilities resolve the plan through `workspacePlanFor` (`planInEffect`) and refuse with the plan name and the `upgradePath` target when the flag is false. The refusal names PDF or SVG to match the surface. | The catalog stays the one source of plan facts, and the refusal names the plan and the route that changes it. The paid export flag covers both file formats. |
| Access | `authorizeExportRead` requires `workspace_read`; an outsider gets not-found, the agent gets `AGENT_ANSWERS.export_document` or `export_canvas`, and a failed room snapshot or an unreadable shape gets `unavailable`. | A surface the person cannot read is refused before anything renders, and the agent cannot hand back a file it never controls. |
| Rich document | `DocProjection.document` is an optional neutral node tree. The collab serializer keeps top-level order and element attrs, turns `Y.XmlText` deltas into marked runs, strips Yjs mark hash suffixes and keeps atom attrs such as `mediaId`. `blocks` remains the flat read model and the renderer falls back to it. | The export needs lists, tables, code blocks and image nodes the flat block text cannot represent, without changing the stored projection existing readers use. |
| Renderer port | `SurfaceExporterPort` lives on `CapabilityContext.exporter`; `apps/web` implements it with PDFKit for the document and tldraw's own SVG export for the canvas. The kernel never imports PDFKit, tldraw, a response object or an app path. | The capability owns the gate and the snapshot, while the app owns fonts, page layout and rendering. |
| Streaming | The document renderer returns a `ReadableStream<Uint8Array>`. PDFKit pauses when the consumer's queue is full and the block loop awaits a checkpoint, so a long document renders a page at a time; cancelling the request destroys the document. The canvas renderer resolves to a stream after tldraw exports the snapshot as one SVG. | The route never buffers a 200-page PDF or returns base64 JSON, and cancelling stops the work. Fixed document dates and deterministic ordering make unchanged inputs produce the same page content. |
| Route | `GET /api/workspaces/:workspaceId/export/:surface` maps `document` and `canvas` to their capabilities and returns `application/pdf` or `image/svg+xml` with `attachment; filename=\"<workspace-slug>-<surface>.<ext>\"`, `cache-control: no-store` and `x-content-type-options: nosniff`. Unknown surfaces answer 404 and refusals use `refusalHttp`. | The browser downloads a file, not a JSON body, and sees the same refusal statuses as every other route. |
| Filename | `exportFilename` slugifies the workspace name, falls back to `workspace` when the slug is empty and appends `-document.pdf` or `-canvas.svg`. | The file is recognizable and safe in a `Content-Disposition` header. |
| Images | The document renderer reads `mediaImage` attrs and resolves bytes through `media_read` on the media row, drawing a placeholder when the file is missing or unreadable. The canvas export renders the stored shape snapshot as tldraw does, without a media lookup. | The document export cannot leak an image from another organization or fail the whole file for one missing picture, and the canvas export stays a pure snapshot read. |
| Document layout | The A4 document contains the workspace title, an archived notice when archived, then headings, marked paragraphs, bullet and ordered lists, tables, code blocks, blockquotes, rules and images in reading order. | It reads like the editor renders it, and the archived state is named in the file. |
| Canvas layout | The canvas export runs tldraw's `editor.getSvgString` on the server in a `happy-dom` window with the stored shapes and bindings, local tldraw font files as data URLs, a rich-text stylesheet and a deterministic server-side text measurement. The tldraw SVG is wrapped in a titled outer SVG that names an archived workspace as archived. Stored agent records with legacy line points or draw segments are normalized before the store accepts them; unknown shape types are skipped. | The SVG is tldraw's own output, including shapes, labels, arrows and fonts, and works with no browser tab open. Serializing renders on one server process protects the shared DOM globals, and React's per-export id prefix is normalized so repeat exports are byte-identical. |
| Surface headers | `SurfaceExportMenu` renders in the document header and in a new canvas header. Each uses its own `Document menu` or `Canvas menu` trigger with `Export as PDF` or `Export as SVG`; the document menu component is not mounted on the canvas. While running it replaces the menu with progress and `Cancel`; a 403 refusal replaces it inline with the capability's message and an `Open Billing` link. | Each surface owns its export action, the render is cancellable, and the upgrade path appears where the action was instead of as a toast. |
| Editor tables | `TableKit` joins the document editor extensions so table nodes exist in the Yjs document and survive collaboration. | Without the table schema the editor would drop table content the export is expected to render. |

## Consequences

- A Free person or organization is refused with the plan name and its upgrade
  target; a paid plan streams the document PDF and the canvas SVG from either
  surface.
- The document PDF carries only document content, the canvas SVG only snapshot
  shapes, and both name an archived workspace as archived.
- The export route needs the document or canvas service and media storage to
  answer; missing room content or media renders as an unavailable surface or a
  placeholder rather than an error toast.
- PDFKit, tldraw and `happy-dom` are web dependencies; the capability kernel
  stays free of all three. The renderer tests parse the produced PDF bytes with
  `pdfjs-dist` to assert text order, page count, repeatability and streaming,
  and parse the canvas SVG to assert tldraw output, labels, archived naming,
  empty boards and byte-identical repeat exports.
- Server-side tldraw needs DOM globals while it renders, so canvas renders are
  queued per process and globals are restored after each render. Text
  measurement uses an approximate line-width model because the server has no
  browser layout; the SVG embeds tldraw's fonts and rich text as HTML so the
  viewing browser lays the text out with real metrics.
- A table can exist in a document and export, but the toolbar does not yet add
  table controls; the agent and collaboration carry table nodes.

## Deferred

- Combined workspace export that composes both files into one archive.
- Canvas image assets in exports; the snapshot content has no asset records.
- A canvas viewport crop or multi-page board export; this slice exports the
  whole stored snapshot as one SVG.
- Figure captions, PDF outlines/bookmarks and tagged-PDF accessibility data.
