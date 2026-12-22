import { Hono } from "hono";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { createClient } from "./createClient";

const app = new Hono().get("/hello", (c) => c.json({ hello: "world" }));
type Api = typeof app;

type Seen = { url: string; init: RequestInit | undefined };

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function recordingFetch(): { send: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];

  const send = (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    seen.push({ url: requestUrl(input), init });
    return Promise.resolve(
      new Response(JSON.stringify({ hello: "world" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  };

  return { send, seen };
}

function hangingFetch(onStart: () => void = () => undefined): typeof fetch {
  return (_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      onStart();
      init?.signal?.addEventListener("abort", () => {
        const reason = init.signal?.reason as unknown;
        reject(reason instanceof Error ? reason : new Error("The request was aborted."));
      });
    });
}

function startedFetch(onStart: () => void): typeof fetch {
  return hangingFetch(onStart);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the shared typed client", () => {
  it("calls the route with browser credentials by default", async () => {
    expectTypeOf(app).toBeObject();
    const { send, seen } = recordingFetch();
    const client = createClient<Api>("http://api.test", { fetch: send });

    const response = await client.hello.$get();

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ hello: "world" });
    expect(seen[0]?.url).toBe("http://api.test/hello");
    expect(seen[0]?.init?.credentials).toBe("include");
    expect(new Headers(seen[0]?.init?.headers).get("authorization")).toBeNull();
    expectTypeOf(body).toEqualTypeOf<{ hello: string }>();
  });

  it("uses the global fetch when no fetch is given", async () => {
    const { send, seen } = recordingFetch();
    vi.stubGlobal("fetch", send);
    const client = createClient<Api>("http://api.test");

    await client.hello.$get();

    expect(seen).toHaveLength(1);
  });

  it("sends a bearer header for a server-to-server call", async () => {
    const { send, seen } = recordingFetch();
    const client = createClient<Api>("http://api.test", {
      fetch: send,
      bearer: "service-secret",
    });

    await client.hello.$get();

    expect(new Headers(seen[0]?.init?.headers).get("authorization")).toBe("Bearer service-secret");
  });

  it("reads a bearer secret for every call", async () => {
    const { send, seen } = recordingFetch();
    let secret = "first-secret";
    const client = createClient<Api>("http://api.test", {
      fetch: send,
      bearer: () => Promise.resolve(secret),
    });

    await client.hello.$get();
    secret = "second-secret";
    await client.hello.$get();

    expect(seen.map((call) => new Headers(call.init?.headers).get("authorization"))).toEqual([
      "Bearer first-secret",
      "Bearer second-secret",
    ]);
  });

  it("aborts a request after the timeout", async () => {
    const client = createClient<Api>("http://api.test", {
      fetch: hangingFetch(),
      timeoutMs: 10,
    });

    await expect(client.hello.$get()).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("keeps a caller's abort signal alongside the timeout", async () => {
    const controller = new AbortController();
    let started: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      started = resolve;
    });
    const client = createClient<Api>("http://api.test", {
      fetch: startedFetch(started),
      timeoutMs: 1_000,
    });

    const pending = client.hello.$get(undefined, { init: { signal: controller.signal } });
    await reached;
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps a caller's abort signal without a timeout", async () => {
    const controller = new AbortController();
    let started: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      started = resolve;
    });
    const client = createClient<Api>("http://api.test", {
      fetch: startedFetch(started),
    });

    const pending = client.hello.$get(undefined, { init: { signal: controller.signal } });
    await reached;
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
