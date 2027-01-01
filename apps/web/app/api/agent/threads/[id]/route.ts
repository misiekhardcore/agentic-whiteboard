import { app } from "@/src/server/api/app";

export async function PATCH(request: Request, _context?: unknown): Promise<Response> {
  void _context;
  return app.fetch(request);
}

export async function DELETE(request: Request, _context?: unknown): Promise<Response> {
  void _context;
  return app.fetch(request);
}
