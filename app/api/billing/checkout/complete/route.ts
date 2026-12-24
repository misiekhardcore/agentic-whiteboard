import { app } from "@/src/server/api/app";

export async function POST(request?: Request, _context?: unknown): Promise<Response> {
  return app.fetch(
    request ?? new Request("http://localhost/api/billing/checkout/complete", { method: "POST" }),
  );
}
