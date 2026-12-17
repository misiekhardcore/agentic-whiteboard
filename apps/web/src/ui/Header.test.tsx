import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";
import { navigationFor } from "./navigation/navigationItems";
import type { ShellUsage } from "./usage";

import type { SessionActor } from "@/src/server/identity/types";

const session: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  person: { name: "Ada Lovelace", email: "ada@example.com", emailVerified: true, image: null },
  organization: { id: "org-1", name: "Personal organization", personal: true },
  role: "member",
};

const navigation = navigationFor({
  actor: session.actor,
  role: session.role,
  organizationId: "org-1",
});

const usage: ShellUsage = {
  planName: "Free",
  used: 3,
  reserved: 0,
  limit: 20,
  remaining: 17,
  periodEnd: null,
  upgrade: null,
};

function textOf(next: ShellUsage | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <Header session={session} navigation={navigation} usage={next} />
    </SidebarProvider>,
  )
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ");
}

describe("Header", () => {
  it("shows the wordmark, the plan badge, the credits meter and the organization initials", () => {
    const text = textOf(usage);

    expect(text).toContain("WorkspAIce");
    expect(text).toContain("Free");
    expect(text).toContain("3/20");
    expect(text).toContain("AL");
    expect(text).toContain("Dashboard");
  });

  it("shows the same logo and wordmark as the landing header", () => {
    const markup = renderToStaticMarkup(
      <SidebarProvider>
        <Header session={session} navigation={navigation} usage={null} />
      </SidebarProvider>,
    );

    expect(markup).toContain('src="/brand/mark.svg"');
    expect(markup).toContain("brand-gradient");
  });

  it("omits the plan badge and meter when the billing view is unavailable", () => {
    const text = textOf(null);

    expect(text).toContain("WorkspAIce");
    expect(text).not.toContain("3/20");
  });
});
