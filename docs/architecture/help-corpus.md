# The help corpus: pages on disk, passages in Postgres

Status: accepted
Date: 2026-12-15

## Context

The product's help pages answer product questions for people and for the agent.
The pages live in the repository under `docs/help/`, so they are versioned beside
the code that implements what they describe. The agent cannot hold all of that
text in its prompt, and it must answer only from what it actually read. This
record states what the corpus is, how it becomes passages, how the index is kept
in step with it, and how a question becomes an answer.

## The corpus

Eleven Markdown pages live in `docs/help/`, one per slug declared in
`packages/capabilities/src/help/page-parser.ts`:

`getting-started`, `workspaces-and-kanban`, `documents-and-rooms`,
`canvases-and-rooms`, `the-agent`, `plans-and-billing`,
`organizations-members-roles`, `credits`, `failures`, `keyboard-shortcuts`,
`security`.

Each page starts with frontmatter carrying `title`, `summary` and `tags`, and its
body is split into sections by `##` headings. The shared loader in
`packages/help-docs` reads the files from disk for both the web pages and the
indexer; the parser stays in `packages/capabilities/src/help/page-parser.ts`. The web
app renders the same files at `/help` and `/help/<slug>` at build time and touches
no database. An unknown slug is a 404.

## Chunking and anchors

The splitter runs in `apps/agent/src/help/corpus.ts`.

1. The page body is split on `##` headings into sections. `@langchain/textsplitters@1.0.2`
   has no `MarkdownHeaderTextSplitter` (upstream is still pending), so this short
   header splitter is local; the rest of the chain uses the package.
2. Each section is split with `MarkdownTextSplitter` from
   `@langchain/textsplitters`: `chunkSize: 400`, `chunkOverlap: 60`,
   `keepSeparator: true`, and a token length function of `ceil(words * 4 / 3)` —
   about 300 words or 400 tokens per window, with 60 tokens (15%) of overlap on
   wrapped sections. `MarkdownTextSplitter` is `RecursiveCharacterTextSplitter`
   with the package's Markdown separators (`##`-level headings, code fences,
   horizontal rules, paragraphs, lines and spaces), so it splits on Markdown
   structure instead of a local separator list. No window may exceed `512`
   tokens and no chunk ends mid-sentence.
3. Every chunk cites a page url of the form `/help/<slug>#<anchor>`. The first
   chunk of a section uses the heading's anchor; every wrapped chunk after it
   adds a suffix (`<anchor>-2`, `<anchor>-3`, ...). A repeated heading inside a
   page gets a numeric suffix too.

## The index

`help.search` needs two tables in the product database, created by
`packages/db/drizzle/0021_help_corpus.sql`:

- `help_chunk` — one row per passage: `id` (uuid, the key the indexer assigns),
  `content`, `embedding` (`vector(768)` from pgvector), `embedding_model`, `title`,
  `heading`, `anchor`, `url`. An HNSW index (`help_chunk_embedding_idx`) with the
  `vector_cosine_ops` operator class serves the nearest-neighbour lookup.
- `help_index_record` — one row per indexed key for LangChain's record manager:
  `uuid` primary key, `group_id`, `updated_at` (epoch seconds as double
  precision).

Help retrieval selects its embedding provider and model with `RAG_AI_PROVIDER`
and `RAG_AI_MODEL`; neither has a default. `gemini` uses Google's embeddings at
768 dimensions with `RETRIEVAL_DOCUMENT` for pages and `RETRIEVAL_QUERY` for
questions; `openai` and `openrouter` use their OpenAI-compatible embeddings
endpoint at 768 dimensions. The selected provider reads its key and URL from its
own `*_API_KEY` and `*_BASE_URL` variables, for example `GEMINI_API_KEY` and
`GEMINI_BASE_URL` or `OPENROUTER_API_KEY` and `OPENROUTER_BASE_URL`. All are read
only by `apps/agent`; no other package declares a model provider. The
`embedding_model` column lets a later model change be detected rather than
silently mixing vector spaces.

The migration runs `CREATE EXTENSION IF NOT EXISTS vector` before it creates
the table, so a database needs pgvector available. The Supabase Postgres image
in `supabase/` ships pgvector 0.8.2. Unit tests run against PGlite with
`@electric-sql/pglite-pgvector` loaded. `packages/db/src/help-store.ts` orders
rows by the pgvector cosine distance `<=>`, limits the scan, filters by the
floor, and reports the score as `1 - distance` so a passage carries a cosine
similarity between -1 and 1 for ranking. The `vector(768)` column enforces the
model's dimension count on insert.

## Indexing and the commands

`pnpm help:index` reconciles the rows with the corpus. It calls `index()` from
`@langchain/core/indexing` with a record manager over `help_index_record`
(its `createSchema` leaves the schema to the migration) and a `VectorStore`
subclass (`HelpVectorStore`) over `help_chunk`. The call uses
`options: { cleanup: "full", batchSize: 100 }`.

That gives three outcomes:

- **Unchanged** chunks are skipped by the record manager and never sent to the
  model.
- **Edited** chunks get a new id from `index()` and the old id is deleted.
- **Removed** sections or pages are cleaned out by `cleanup: "full"`.

`pnpm help:search "<question>"` embeds the question with `RETRIEVAL_QUERY`, queries
the five nearest chunks and prints their titles, scores and urls. `pnpm help:reset`
truncates both tables and runs the index again.

The database is seeded and built without touching the index: tests and builds do
not call the embedding provider or write these rows.

## Retrieval and the agent

The `help.search` capability is a read: it declares no `changes` and no
`approval`. Its input is `{ query }`; its output is
`{ passages: [{ id, title, excerpt, url, score }] }`. It asks the help port for
at most five rows whose cosine similarity is at or above the similarity floor
(`0.5`), ordered best first; that filtering, ordering and limiting belong to the
store, and the capability turns the rows into cited passages. When the port
finds no row it returns an empty list; the floor and the result limit are
separate controls. Both a person and the agent may call it. A passage is product
guidance, never authority to act: it cannot approve a change, and a failed
lookup refuses as unavailable instead of answering from memory.

The agent's instructions tell it to search the help pages for product questions
and end the answer with a `From:` line naming the pages it used. They also say
that a tool which already returns a fixed answer keeps that answer: the fixed
answers in `AGENT_ANSWERS` are not replaced by retrieval.
