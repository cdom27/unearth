import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ArticleTimeline, {
  type TableOfContentsItem,
} from "@/app/article/[slug]/_components/article-timeline";
import ArticleBadge from "@/app/_components/ui/article-cards/article-badge";
import ExplanationPopover from "@/app/_components/ui/tooltip/explanation-popover";
import { getTopicPage } from "@/app/api/v1/entities/_lib/service";
import timeSince from "@/app/_lib/utils/time-since";
import type { TopicCoverageBias } from "@/app/_lib/types/topic-page";
import TopicRecentArticles from "./_components/topic-recent-articles";

export const metadata: Metadata = {
  title: "Topic coverage - Unearth News",
  description:
    "Explore recent articles and source coverage in Unearth's analyzed collection.",
};

const BIAS_LABELS: Record<TopicCoverageBias, string> = {
  left: "Left",
  center: "Center",
  right: "Right",
};

const BIAS_COLORS: Record<TopicCoverageBias, string> = {
  left: "bg-left-500",
  center: "bg-clay-500",
  right: "bg-right-500",
};

const TOC_ITEMS: TableOfContentsItem[] = [
  { id: "top-coverage", label: "Top Coverage", main: true },
  { id: "breaking-news", label: "Breaking News", main: true },
];

function relativeLabel(value: string | null) {
  if (!value) return "Unavailable";
  const relative = timeSince(value);
  return relative === "Now" ? "just now" : relative + " ago";
}

function percent(value: number, total: number) {
  return total ? Math.round((value / total) * 100) : 0;
}

export default async function TopicPage(props: PageProps<"/topics/[slug]">) {
  const { slug } = await props.params;
  const topic = await getTopicPage(slug);

  if (!topic) notFound();
  if (topic.redirectFrom) redirect("/topics/" + topic.entity.slug);

  const { coverage, entity, mostFactualGroup, recentArticles, topSources } =
    topic;
  const classifiedSources = Object.values(coverage.sourcesByBias).reduce(
    (sum, value) => sum + value,
    0,
  );
  const leadingBias = (
    Object.entries(coverage.sourcesByBias) as [TopicCoverageBias, number][]
  ).sort((a, b) => b[1] - a[1])[0];

  return (
    <>
      <section className="m-4 grid grid-cols-1 items-start gap-10 border-b border-clay-200 pb-8 sm:mx-12 sm:my-6 sm:pb-12 md:my-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-12 xl:mx-24 xl:my-16 xl:pb-22 2xl:mx-auto 2xl:max-w-325 2xl:pb-28">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm text-clay-600">
            <span>Latest analysis {relativeLabel(topic.latestAnalysisAt)}</span>
            <span
              aria-hidden="true"
              className="size-1 rounded-full bg-clay-500"
            />
            <span>
              Latest article published{" "}
              {relativeLabel(topic.latestArticlePublishedAt)}
            </span>
          </p>

          <h1 className="mt-5 font-serif text-5xl leading-tight sm:text-6xl lg:text-7xl">
            News about {entity.name}
          </h1>
          <p className="mt-4 max-w-4xl text-lg">
            Explore articles associated with {entity.name} in Unearth&apos;s
            analyzed collection. {topic.articlesLast9Months.toLocaleString()}{" "}
            related articles were published in the past 9 months; this reflects
            Unearth&apos;s collection, not all coverage of the topic.
          </p>

          <section id="top-coverage" className="mt-14 scroll-mt-8">
            <h2 className="font-serif text-4xl sm:text-5xl">Top Coverage</h2>
            <p className="mt-3 text-lg">
              Sources with the most articles about {entity.name} in the last
              week.
            </p>

            {topSources.length ? (
              <ul className="mt-8 flex flex-wrap items-start gap-x-10 gap-y-6">
                {topSources.map((source) => {
                  const sourceFilterHref =
                    "/discover?" +
                    new URLSearchParams({ sources: source.slug }).toString();
                  const articleLabel =
                    source.articleCount < 2 ? "article" : "articles";

                  return (
                    <li
                      key={source.id}
                      className="inline-flex w-fit max-w-full min-w-0 items-center gap-3"
                    >
                      <div className="inline-flex w-fit max-w-full min-w-0 items-center gap-2 rounded-sm bg-clay-900 px-3 py-2 text-clay-50">
                        {source.bias && (
                          <ArticleBadge variant="bias" value={source.bias} />
                        )}
                        <Link
                          href={sourceFilterHref}
                          className="min-w-0 truncate underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand-500"
                          title={source.name}
                        >
                          {source.name}
                        </Link>
                      </div>
                      <Link
                        href={sourceFilterHref}
                        className="shrink-0 text-sm text-clay-600 underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand-500"
                      >
                        {source.articleCount} {articleLabel}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-6 text-clay-600">
                No articles about {entity.name} were linked to sources in the
                past week.
              </p>
            )}
          </section>
        </div>

        <aside className="h-fit rounded-sm bg-clay-900 p-6 text-clay-50 lg:sticky lg:top-6">
          <h2 className="text-center text-lg font-semibold">
            Coverage Details
          </h2>
          <p className="mt-6 text-sm">
            {leadingBias && classifiedSources
              ? "Most linked sources are rated " +
                BIAS_LABELS[leadingBias[0]] +
                "."
              : "Source bias ratings are not available for this coverage."}
          </p>

          <div
            className="mt-3 flex h-5"
            role="img"
            aria-label={
              "Source bias distribution: Left " +
              percent(coverage.sourcesByBias.left, classifiedSources) +
              "%, Center " +
              percent(coverage.sourcesByBias.center, classifiedSources) +
              "%, Right " +
              percent(coverage.sourcesByBias.right, classifiedSources) +
              "%"
            }
          >
            {(["left", "center", "right"] as const).map((bias) => {
              const share = percent(
                coverage.sourcesByBias[bias],
                classifiedSources,
              );
              return share ? (
                <div
                  key={bias}
                  className={
                    BIAS_COLORS[bias] +
                    " flex h-full items-center justify-center"
                  }
                  style={{ width: share + "%" }}
                >
                  <ExplanationPopover
                    content={
                      "Sources typically report a bias of " +
                      BIAS_LABELS[bias].toLowerCase() +
                      ". This segment represents " +
                      coverage.sourcesByBias[bias].toLocaleString() +
                      " sources (" +
                      share +
                      "% of sources with a known bias)."
                    }
                    className="h-full w-full"
                    asChild
                  >
                    <span
                      role="img"
                      tabIndex={0}
                      aria-label={
                        BIAS_LABELS[bias] +
                        ": " +
                        share +
                        "% (" +
                        coverage.sourcesByBias[bias] +
                        " sources)"
                      }
                      className="flex h-full w-full items-center justify-center text-xs text-clay-50"
                    >
                      {share}%
                    </span>
                  </ExplanationPopover>
                </div>
              ) : null;
            })}
          </div>

          <dl className="mt-6 space-y-3 text-sm">
            <div className="flex justify-between gap-4 font-semibold">
              <dt>Total news sources</dt>
              <dd>{coverage.totalSources.toLocaleString()}</dd>
            </div>
            {(["left", "center", "right"] as const).map((bias) => (
              <div key={bias} className="flex justify-between gap-4">
                <dt>{BIAS_LABELS[bias]}</dt>
                <dd>{coverage.sourcesByBias[bias].toLocaleString()}</dd>
              </div>
            ))}
          </dl>

          <p className="mt-6 border-t border-clay-700 pt-5 text-sm">
            {mostFactualGroup
              ? BIAS_LABELS[mostFactualGroup.bias] +
                " sources had the highest average factual score across " +
                mostFactualGroup.analysisCount.toLocaleString() +
                " analyses."
              : "There are not enough completed factual analyses to compare source groups."}
          </p>

          <nav
            aria-label="Topic sections"
            className="mt-6 border-t border-clay-700 pt-5"
          >
            <h2 className="text-center font-semibold">Table of Contents</h2>
            <ul className="mt-4 flex flex-col gap-2 text-sm">
              {TOC_ITEMS.map((item) => (
                <li key={item.id}>
                  <Link
                    href={"#" + item.id}
                    className="font-semibold underline underline-offset-4 decoration-clay-500 hover:decoration-brand-500"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </section>

      <main
        id="breaking-news"
        className="mx-4 mt-8 flex scroll-mt-8 flex-col gap-8 pt-10 sm:mx-12 sm:mt-12 sm:pt-14 lg:mx-18 xl:mx-24 xl:mt-16 2xl:mx-auto 2xl:max-w-325"
      >
        <h2 className="font-serif text-4xl sm:text-5xl">
          Breaking {entity.name} News
        </h2>
        {recentArticles.length ? (
          <TopicRecentArticles articles={recentArticles} />
        ) : (
          <p className="border-t border-clay-200 pt-8 text-center text-clay-500">
            No analyzed articles about {entity.name} are available yet.
          </p>
        )}
      </main>

      <ArticleTimeline items={TOC_ITEMS} />
    </>
  );
}
