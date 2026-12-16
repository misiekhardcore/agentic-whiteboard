import { Badge } from "@konopskidev/ui/components/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@konopskidev/ui/components/breadcrumb";
import { HELP_PAGE_SLUGS } from "@v2/capabilities";
import { readHelpPage } from "@v2/help-docs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_PAGE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/help/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const page = await readHelpPage(slug);
  if (page === null) return { title: "Help" };

  return { title: page.title, description: page.summary };
}

export default async function HelpPageView({ params }: PageProps<"/help/[slug]">) {
  const { slug } = await params;
  const page = await readHelpPage(slug);
  if (page === null) notFound();

  return (
    <main className="container-prose stack-loose py-12">
      <header className="stack-tight border-b border-border pb-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href="/help">Help</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{page.title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <h1 className="page-title">{page.title}</h1>
        <p className="text-muted-foreground">{page.summary}</p>
        <div className="flex flex-wrap gap-1.5">
          {page.tags.map((tag) => (
            <Badge key={tag} variant="tag">
              {tag}
            </Badge>
          ))}
        </div>
      </header>

      <article className="prose-article">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{page.body}</ReactMarkdown>
      </article>

      <footer className="border-t border-border pt-4 text-sm">
        <Link href="/help">Back to all help pages</Link>
      </footer>
    </main>
  );
}
