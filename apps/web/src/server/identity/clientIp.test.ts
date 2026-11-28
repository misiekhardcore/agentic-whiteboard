import { describe, expect, it } from "vitest";

import { clientIp } from "./clientIp";

describe("clientIp", () => {
  it("uses the hop the nearest proxy appended, not the address a client seeded", () => {
    // A client that sends its own `x-forwarded-for` gets it appended to, so the
    // first entry is the client's claim and the last one is the proxy's fact.
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" });

    expect(clientIp(headers)).toBe("203.0.113.7");
  });

  it("falls back to the direct address header", () => {
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.9" }))).toBe("198.51.100.9");
  });

  it("skips a forwarding entry that is not an address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-address" }))).toBe("unknown");
  });

  it("skips an absurdly long entry instead of storing it as a key", () => {
    const headers = new Headers({ "x-forwarded-for": "1".repeat(200) });

    expect(clientIp(headers)).toBe("unknown");
  });

  it("names an unknown caller once, so attempts still share a budget", () => {
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
