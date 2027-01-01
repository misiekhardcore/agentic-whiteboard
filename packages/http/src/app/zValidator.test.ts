import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createApp } from "./createApp";
import { zValidator } from "./zValidator";

const INVALID = "A turn needs a run id and its message text.";

const turnSchema = z.object(
  {
    runId: z.string({ error: INVALID }),
    text: z.string({ error: INVALID }).transform((value) => value.trim()),
  },
  { error: INVALID },
);

function appWithBody() {
  return createApp().post("/turn", zValidator("json", turnSchema, INVALID), (c) =>
    c.json(c.req.valid("json")),
  );
}

describe("the shared input check", () => {
  it("hands the transformed body to the route", async () => {
    const response = await appWithBody().request("/turn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "  Read it.  " }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ runId: "run-1", text: "Read it." });
  });

  it("answers an invalid body in the shared error shape", async () => {
    const response = await appWithBody().request("/turn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1" }),
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: INVALID });
  });
});
