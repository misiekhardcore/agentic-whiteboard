import type { AgentAppType } from "@v2/agent/app-type";
import type { HttpErrorBody } from "@v2/http/app";
import type { InferResponseType } from "hono/client";
import { hc } from "hono/client";
import { describe, expectTypeOf, it } from "vitest";

describe("the agent app type", () => {
  it("is exported for another package to call without loading the agent", () => {
    const client = hc<AgentAppType>("http://agent.local");

    expectTypeOf(client.health.$get).toBeFunction();
    expectTypeOf(client.turns.$post).toBeFunction();
    expectTypeOf(client.threads[":conversationId"].$get).toBeFunction();
    expectTypeOf(client.runs[":runId"].stop.$post).toBeFunction();
    expectTypeOf(client.approvals.decision.$post).toBeFunction();
  });

  it("gives hc the shared error body on every route", () => {
    expectTypeOf<
      InferResponseType<ReturnType<typeof hc<AgentAppType>>["health"]["$get"], 401>
    >().toEqualTypeOf<HttpErrorBody>();
  });
});
