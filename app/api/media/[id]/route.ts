import { app } from "@/src/server/api/app";

export async function GET(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(request ?? new Request("http://localhost/api/media/x"));
}

export async function DELETE(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(request ?? new Request("http://localhost/api/media/x", { method: "DELETE" }));
}
