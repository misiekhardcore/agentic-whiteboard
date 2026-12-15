import type { Metadata } from "next";
import Link from "next/link";

import { loadHelpPages } from "@/src/server/help/corpus";

export const metadata: Metadata = {
  title: "Help",
  description:
    "How WorkspAIce works: workspaces, documents, canvases, the agent, plans and security.",
};

export default async function HelpPage() {
  const pages = await loadHelpPages();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-2">
        <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          WorkspAIce help
        </p>
        <h1 className="font-display text-h1">Help</h1>
        <p className="text-sm text-muted-foreground">
          Short pages on how the product works, from your first workspace to billing and security.
        </p>
      </header>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pages.map((page) => (
          <li key={page.slug}>
            <Link
              href={`/help/${page.slug}`}
              className="card flex h-full flex-col gap-2 p-5 transition-colors hover:border-foreground/30"
            >
              <h2 className="font-display text-lg font-semibold">{page.title}</h2>
              <p className="text-sm text-muted-foreground">{page.summary}</p>
              <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                {page.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
