CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "help_chunk" (
	"id" uuid PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(768) NOT NULL,
	"embedding_model" text NOT NULL,
	"title" text NOT NULL,
	"heading" text NOT NULL,
	"anchor" text NOT NULL,
	"url" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "help_chunk_embedding_idx" ON "help_chunk" USING hnsw ("embedding" vector_cosine_ops);
--> statement-breakpoint
CREATE TABLE "help_index_record" (
	"uuid" uuid PRIMARY KEY NOT NULL,
	"group_id" text,
	"updated_at" double precision NOT NULL
);
