import { describe, expect, it, vi } from "vitest";

import { runAction } from "./runAction";

describe("runAction", () => {
  it("passes a success result to the success handler", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();

    await runAction(
      () => Promise.resolve({ ok: true as const, link: "shared" }),
      onSuccess,
      onError,
    );

    expect(onSuccess).toHaveBeenCalledWith({ ok: true, link: "shared" });
    expect(onError).not.toHaveBeenCalled();
  });

  it("passes a refusal message to the error handler", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();

    await runAction(
      () => Promise.resolve({ ok: false as const, error: "Not allowed." }),
      onSuccess,
      onError,
    );

    expect(onError).toHaveBeenCalledWith("Not allowed.");
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("accepts a result with handlers omitted", async () => {
    await expect(runAction(() => Promise.resolve({ ok: true as const }))).resolves.toBeUndefined();
  });
});
