import { app } from "@/src/server/api/app";

export async function GET(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(request ?? new Request("http://localhost/api/canvas/snapshot"));
}

export async function PUT(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(
    request ?? new Request("http://localhost/api/canvas/snapshot", { method: "PUT" }),
  );
}
