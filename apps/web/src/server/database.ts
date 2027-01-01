import { optional } from "@v2/config/env/read";
import { createDatabase } from "@v2/db";

const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

function databaseUrl(): string {
  return optional(process.env, "DATABASE_URL", LOCAL_DATABASE_URL);
}

export const databaseHandle = createDatabase(databaseUrl());

export const database = databaseHandle.database;
