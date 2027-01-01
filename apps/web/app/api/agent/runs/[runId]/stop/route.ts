import { app } from "@/src/server/api/app";

export async function POST(request: Request, _context?: unknown): Promise<Response> {
  void _context;
  return app.fetch(request);
}
