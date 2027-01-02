import { describe, expect, it, vi } from "vitest";

const success = vi.hoisted(() => vi.fn());

vi.mock("@konopskidev/ui/components/sonner", () => ({ toast: { success } }));

import { announceCheckoutComplete } from "./announceCheckoutComplete";

describe("announceCheckoutComplete", () => {
  it("names the plan in a success toast with one id per plan", () => {
    announceCheckoutComplete("pro", "Pro");

    expect(success).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledWith("Payment received for Pro.", { id: "checkout:pro" });
  });
});
