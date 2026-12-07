import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/app/_lib/db/client";
import { analyses, articles } from "@/app/_lib/db/schema";
import { normalizeURL } from "@/app/_lib/normalize-url";
import AnalyzeHandoff from "./_components/analyze-handoff";

export default async function AnalyzePage({
  searchParams,
}: {
  searchParams: Promise<{
    [key: string]: string | string[] | undefined;
  }>;
}) {
  const params = await searchParams;
  if (typeof params.url !== "string") redirect("/discover");

  let articleUrl: string | null = null;
  try {
    const parsedUrl = new URL(params.url);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      redirect("/discover");
    }
    articleUrl = normalizeURL(params.url);
  } catch {
    redirect("/discover");
  }
  if (!articleUrl) redirect("/discover");

  const [existing] = await db
    .select({ title: articles.title, slug: analyses.slug })
    .from(articles)
    .leftJoin(analyses, eq(analyses.articleId, articles.id))
    .where(eq(articles.url, articleUrl))
    .limit(1);

  if (existing?.slug) redirect(`/article/${encodeURIComponent(existing.slug)}`);

  let sourceName = articleUrl;
  try {
    sourceName = new URL(articleUrl).hostname;
  } catch {
    // normalizeURL already validated this URL.
  }

  return (
    <AnalyzeHandoff
      articleUrl={articleUrl}
      title={existing?.title ?? sourceName}
    />
  );
}
