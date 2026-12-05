"use client";

import Link from "next/link";
import ArticleBadge from "@/app/_components/ui/article-cards/article-badge";
import ArticleCardBase from "@/app/_components/ui/article-cards/article-card-base";
import type { TopicArticle } from "@/app/_lib/types/topic-page";

export default function TopicRecentArticles({
  articles,
}: {
  articles: TopicArticle[];
}) {
  return (
    <div className="grid grid-cols-1 gap-12 md:grid-cols-2 xl:grid-cols-3">
      {articles.map((item) => {
        const card = (
          <ArticleCardBase
            article={item.article}
            source={item.source}
            badge={
              <ArticleBadge
                variant="time"
                timeStamp={item.article.publishedAt ?? ""}
              />
            }
          />
        );

        return item.slug ? (
          <Link
            key={item.article.url}
            href={"/article/" + item.slug}
            className="group block h-full"
          >
            {card}
          </Link>
        ) : (
          <a
            key={item.article.url}
            href={item.article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group block h-full"
          >
            {card}
          </a>
        );
      })}
    </div>
  );
}
