import { app } from "@/src/server/api/app";

export async function GET(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(request ?? new Request("http://localhost/api/auth"));
}

export async function POST(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(request ?? new Request("http://localhost/api/auth", { method: "POST" }));
}
