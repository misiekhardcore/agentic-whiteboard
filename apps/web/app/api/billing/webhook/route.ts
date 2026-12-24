import { app } from "@/src/server/api/app";

export async function POST(request: Request): Promise<Response> {
  return app.fetch(request);
}

export const runtime = "nodejs";
