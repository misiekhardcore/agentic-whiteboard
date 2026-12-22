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

describe("the realtime change sender", () => {
  it("sends the announcement's identifiers at the announcement's time", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const send = realtimeChangeSender(
      { url: "https://realtime.example/", key: "sb_secret_key" },
      { fetchImpl },
    );

    await expect(send(announcement)).resolves.toBe("sent");

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://realtime.example/realtime/v1/api/broadcast");
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [
        {
          topic: "app:org:org-1",
          event: "changes",
          private: true,
          payload: { keys: ["workspace:ws-1"], at: "2026-12-22T10:00:00.000Z" },
        },
      ],
    });
    expect(init.body).not.toContain("secret document text");
  });

  it("sends nothing when no target is configured", async () => {
    const fetchImpl = vi.fn();

    await expect(realtimeChangeSender(null, { fetchImpl })(announcement)).resolves.toBe("skipped");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
