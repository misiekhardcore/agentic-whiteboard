import { describe, expect, it } from "vitest";

import { broadcastChanges, BROADCAST_TIMEOUT_MS } from "./realtime-broadcast";

const target = { url: "http://127.0.0.1:8000", key: "sb_secret_server" };

const batches = [
  { topic: "app:org:org-9", keys: ["workspaces", "workspace:ws-1"] },
  { topic: "app:user:user-1", keys: ["organization"] },
];

type Call = { url: string; init: RequestInit };
type FetchInput = Parameters<typeof fetch>[0];
type FakeFetch = (input: FetchInput, init?: RequestInit) => Promise<Response>;

function urlOf(input: FetchInput): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

function recorder(status = 202): { calls: Call[]; fetchImpl: FakeFetch } {
  const calls: Call[] = [];

  return {
    calls,
    fetchImpl: (input, init) => {
      const url = urlOf(input);
      calls.push({ url, init: init ?? {} });
      return Promise.resolve(new Response("{}", { status }));
    },
  };
}

function jsonOf(call: Call): {
  messages: Array<{
    topic: string;
    event: string;
    private: boolean;
    payload: { keys: string[]; at: string };
  }>;
} {
  return JSON.parse(call.init.body as string) as ReturnType<typeof jsonOf>;
}

describe("broadcastChanges", () => {
  it("posts one private batch per topic, with the keys and a timestamp", async () => {
    const { calls, fetchImpl } = recorder();
    const at = new Date("2026-11-30T12:00:00.000Z");

    const outcome = await broadcastChanges(batches, target, { fetchImpl, now: () => at });

    expect(outcome).toBe("sent");
    expect(calls).toHaveLength(2);
    expect(calls.map((call) => call.url)).toEqual([
      "http://127.0.0.1:8000/realtime/v1/api/broadcast",
      "http://127.0.0.1:8000/realtime/v1/api/broadcast",
    ]);

    const first = jsonOf(calls[0] as Call);
    expect(first.messages).toEqual([
      {
        topic: "app:org:org-9",
        event: "changes",
        private: true,
        payload: { keys: ["workspaces", "workspace:ws-1"], at: at.toISOString() },
      },
    ]);
    expect(jsonOf(calls[1] as Call).messages[0]?.topic).toBe("app:user:user-1");
  });

  it("presents the server key and aborts after two seconds", async () => {
    const { calls, fetchImpl } = recorder();

    const [firstBatch] = batches;
    if (firstBatch === undefined) throw new Error("The change produced no batch.");

    await broadcastChanges([firstBatch], target, { fetchImpl });

    const [call] = calls as [Call];
    const headers = call.init.headers as Record<string, string>;
    expect(call.init.method).toBe("POST");
    expect(headers.apikey).toBe(target.key);
    expect(headers.authorization).toBe(`Bearer ${target.key}`);
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(BROADCAST_TIMEOUT_MS).toBe(2_000);
  });

  it("swallows a failed delivery: freshness is all that is at stake", async () => {
    const failed = (): Promise<Response> => Promise.reject(new Error("gateway is down"));

    await expect(broadcastChanges(batches, target, { fetchImpl: failed })).resolves.toBe("failed");
  });

  it("treats a non-success answer as a failed delivery, not an exception", async () => {
    const { fetchImpl } = recorder(500);

    await expect(broadcastChanges(batches, target, { fetchImpl })).resolves.toBe("failed");
  });

  it("sends nothing when there is no stack to send to or nothing to announce", async () => {
    const { calls, fetchImpl } = recorder();

    await expect(broadcastChanges(batches, { url: "", key: "" }, { fetchImpl })).resolves.toBe(
      "skipped",
    );
    await expect(broadcastChanges([], target, { fetchImpl })).resolves.toBe("skipped");
    expect(calls).toHaveLength(0);
  });
});
