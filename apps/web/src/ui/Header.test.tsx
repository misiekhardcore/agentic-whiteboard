import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";
import { navigationFor } from "./navigation/navigationItems";

import type { SessionActor } from "@/src/server/identity/types";

const session: SessionActor = {
  actor: { type: "user", userId: "user-1", accountId: "org-1" },
  person: { name: "Ada Lovelace", email: "ada@example.com", emailVerified: true },
  account: { id: "org-1", organizationId: "org-1", name: "Personal account" },
  role: "member",
};

const navigation = navigationFor({
  actor: session.actor,
  role: session.role,
  accountId: "org-1",
});

function textOf(usage: { planName: string; used: number; included: number } | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <Header session={session} navigation={navigation} usage={usage} />
    </SidebarProvider>,
  )
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ");
}

describe("Header", () => {
  it("shows the wordmark, the plan badge, the prompts meter and the account initials", () => {
    const text = textOf({ planName: "Free", used: 3, included: 20 });

    expect(text).toContain("WorkspAIce");
    expect(text).toContain("Free");
    expect(text).toContain("3 / 20");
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
    expect(text).not.toContain("3 / 20");
  });
});
