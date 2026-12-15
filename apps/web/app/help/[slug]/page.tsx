import { HELP_PAGE_SLUGS } from "@v2/capabilities";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { loadHelpPage } from "@/src/server/help/corpus";

export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_PAGE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/help/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadHelpPage(slug);
  if (page === null) return { title: "Help" };

  return { title: page.title, description: page.summary };
}

export default async function HelpPageView({ params }: PageProps<"/help/[slug]">) {
  const { slug } = await params;
  const page = await loadHelpPage(slug);
  if (page === null) notFound();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-2 border-b border-border pb-6">
        <Link
          href="/help"
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          ← All help pages
        </Link>
        <h1 className="font-display text-h1">{page.title}</h1>
        <p className="text-sm text-muted-foreground">{page.summary}</p>
      </header>

      <article className="flex flex-col gap-3 text-sm leading-6 [&_a]:underline [&_a]:underline-offset-4 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h2]:mt-6 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ol_li]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_table]:w-full [&_td]:border-t [&_td]:border-border [&_td]:py-1.5 [&_td]:pr-3 [&_th]:border-b [&_th]:border-border [&_th]:py-1.5 [&_th]:pr-3 [&_th]:text-left [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{page.body}</ReactMarkdown>
      </article>

      <footer className="border-t border-border pt-4 text-sm">
        <Link href="/help" className="text-muted-foreground underline-offset-4 hover:underline">
          Back to all help pages
        </Link>
      </footer>
    </main>
  );
}
