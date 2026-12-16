import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { readHelpPages } from "@v2/help-docs";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Help",
  description:
    "How WorkspAIce works: workspaces, documents, canvases, the agent, plans and security.",
};

export default async function HelpPage() {
  const pages = await readHelpPages();

  return (
    <main className="container-prose stack-loose py-12">
      <header className="stack-tight">
        <p className="eyebrow">WorkspAIce help</p>
        <h1 className="page-title">Help</h1>
        <p className="text-muted-foreground">
          Short pages on how the product works, from your first workspace to billing and security.
        </p>
      </header>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pages.map((page) => (
          <li key={page.slug}>
            <Card interactive className="h-full">
              <Link
                href={`/help/${page.slug}`}
                className="flex h-full flex-col text-inherit no-underline"
              >
                <CardHeader>
                  <CardTitle asChild>
                    <h2>{page.title}</h2>
                  </CardTitle>
                  <CardDescription>{page.summary}</CardDescription>
                </CardHeader>
                <CardContent className="mt-auto">
                  <div className="flex flex-wrap gap-1.5">
                    {page.tags.map((tag) => (
                      <Badge key={tag} variant="tag">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
