import type { EntityType } from "./entities";
import type { BreakingNews } from "./breaking-news";

export type TopicCoverageBias = "left" | "center" | "right";

export type TopicPageEntity = {
  id: string;
  name: string;
  slug: string;
  type: EntityType;
};

export type TopicCoverageBreakdown = {
  totalSources: number;
  sourcesByBias: Record<TopicCoverageBias, number>;
};

export type TopicFactualityWinner = {
  bias: TopicCoverageBias;
  averageFactualScore: number;
  analysisCount: number;
};

export type TopicSource = {
  id: string;
  name: string;
  slug: string;
  bias: "Left" | "Lean Left" | "Center" | "Lean Right" | "Right" | null;
  articleCount: number;
};

export type TopicArticle = BreakingNews & {
  /** Analysis slugs are unavailable for cached articles without an analysis. */
  slug: string | null;
};

export type TopicPageResult = {
  entity: TopicPageEntity;
  redirectFrom: string | null;
  latestAnalysisAt: string | null;
  latestArticlePublishedAt: string | null;
  articlesLast9Months: number;
  coverage: TopicCoverageBreakdown;
  mostFactualGroup: TopicFactualityWinner | null;
  topSources: TopicSource[];
  recentArticles: TopicArticle[];
};
