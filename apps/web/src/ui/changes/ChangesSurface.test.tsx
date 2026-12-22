import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({ enabled: [] as boolean[] }));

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
      <ChangesSurface enabled>
        <p>Signed in</p>
      </ChangesSurface>,
    );

    expect(markup).toContain("Signed in");
    expect(seen.enabled).toEqual([true]);
  });

  it("opens no socket for a signed-out page, whatever its path", () => {
    const markup = renderToStaticMarkup(
      <ChangesSurface enabled={false}>
        <p>Signed out</p>
      </ChangesSurface>,
    );

    expect(markup).toContain("Signed out");
    expect(seen.enabled).toEqual([false]);
  });
});
