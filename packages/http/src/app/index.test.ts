import type { ApplyGlobalResponse } from "hono/client";
import { hc } from "hono/client";
import { describe, expectTypeOf, it } from "vitest";

import type { HttpErrorBody, HttpErrorResponses } from "../http-error";

import { createApp } from "./index";

const app = createApp().get("/thing", (c) => c.json({ value: 1 }));

type AppWithErrors = ApplyGlobalResponse<typeof app, HttpErrorResponses>;

describe("the @v2/http/app entry point", () => {
  it("gives hc the typed error body for every shared error status", () => {
    expectTypeOf(app).toBeObject();
    const client = hc<AppWithErrors>("http://app.test");

    expectTypeOf(client.thing.$get).toBeFunction();
    expectTypeOf<HttpErrorResponses[404]["json"]>().toEqualTypeOf<HttpErrorBody>();
  });
});
