import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => {
  const enabled: boolean[] = [];
  return { enabled };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/sign-in",
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("./ChangesProvider", () => ({ useChangesDispatch: () => () => {} }));
vi.mock("./useChangeChannels", () => ({
  useChangeChannels: ({ enabled }: { enabled: boolean }) => {
    seen.enabled.push(enabled);
  },
}));

import { ChangesSurface } from "./ChangesSurface";

beforeEach(() => {
  seen.enabled = [];
});

describe("ChangesSurface", () => {
  it("opens the socket for a signed-in page, whatever its path", () => {
    const markup = renderToStaticMarkup(
      <ChangesSurface>
        <p>Signed in</p>
      </ChangesSurface>,
    );

    expect(markup).toContain("Signed in");
    expect(seen.enabled).toEqual([true]);
  });
});
