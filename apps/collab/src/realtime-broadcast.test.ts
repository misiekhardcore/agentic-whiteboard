import { describe, expect, it, vi } from "vitest";

import { realtimeChangeSender } from "./realtime-broadcast";

const announcement = {
  id: "row-1",
  surface: "DOC",
  transactionId: "tx-1",
  topic: "app:org:org-1",
  keys: ["workspace:ws-1"],
  at: "2026-12-22T10:00:00.000Z",
  content: "secret document text",
};

function jsonResponse(status = 200): Response {
  return new Response("{}", { status, headers: { "content-type": "application/json" } });
}

describe("the realtime change sender", () => {
  it("posts a private broadcast that carries identifiers only", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse());
    const send = realtimeChangeSender(
      { url: "https://realtime.example/", key: "sb_secret_key" },
      { fetchImpl },
    );

    await expect(send(announcement)).resolves.toBe("sent");

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://realtime.example/realtime/v1/api/broadcast");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "content-type": "application/json",
      apikey: "sb_secret_key",
      authorization: "Bearer sb_secret_key",
    });

    const rawBody = typeof init.body === "string" ? init.body : "";
    const body = JSON.parse(rawBody) as {
      messages: { topic: string; event: string; private: boolean; payload: unknown }[];
    };
    expect(body.messages).toEqual([
      {
        topic: "app:org:org-1",
        event: "changes",
        private: true,
        payload: { keys: ["workspace:ws-1"], at: "2026-12-22T10:00:00.000Z" },
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("secret document text");
  });

  it("skips without calling the gateway when no target is configured", async () => {
    const fetchImpl = vi.fn();

    await expect(realtimeChangeSender(null, { fetchImpl })(announcement)).resolves.toBe("skipped");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports a failed delivery when the gateway refuses or the request fails", async () => {
    const refusing = realtimeChangeSender(
      { url: "https://realtime.example", key: "key" },
      { fetchImpl: vi.fn().mockResolvedValue(jsonResponse(503)) },
    );
    const unreachable = realtimeChangeSender(
      { url: "https://realtime.example", key: "key" },
      { fetchImpl: vi.fn().mockRejectedValue(new Error("down")) },
    );

    await expect(refusing(announcement)).resolves.toBe("failed");
    await expect(unreachable(announcement)).resolves.toBe("failed");
  });
});
