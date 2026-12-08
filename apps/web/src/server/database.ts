import { createDatabase } from "@v2/db";

const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  return url === undefined || url.length === 0 ? LOCAL_DATABASE_URL : url;
}

export const databaseHandle = createDatabase(databaseUrl());

export const database = databaseHandle.database;
