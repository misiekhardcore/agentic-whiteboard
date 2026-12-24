import { app } from "@/src/server/api/app";

export async function GET(request: Request): Promise<Response> {
  return app.fetch(request);
}

export async function POST(request: Request): Promise<Response> {
  return app.fetch(request);
}
