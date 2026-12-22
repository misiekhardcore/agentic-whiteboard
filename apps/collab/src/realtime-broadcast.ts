import { broadcastChanges } from "@v2/http";
import type { BroadcastTarget } from "@v2/http";

import type { PublishAnnouncement } from "./change-dispatcher";

export function realtimeChangeSender(
  target: BroadcastTarget | null,
  options: { fetchImpl?: typeof fetch } = {},
): PublishAnnouncement {
  return (announcement) =>
    broadcastChanges(
      [{ topic: announcement.topic, keys: announcement.keys }],
      target ?? { url: "", key: "" },
      { fetchImpl: options.fetchImpl, now: () => new Date(announcement.at) },
    );
}
