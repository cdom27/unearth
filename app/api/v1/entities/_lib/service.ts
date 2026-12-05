import {
  and,
  asc,
  avg,
  count,
  desc,
  eq,
  gte,
  isNull,
  isNotNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/app/_lib/db/client";
import {
  articleEntities,
  analyses,
  articles,
  entities,
  entityAliases,
  entityExtractionRuns,
  sources,
} from "@/app/_lib/db/schema";
import type {
  TopicArticle,
  TopicCoverageBias,
  TopicPageResult,
} from "@/app/_lib/types/topic-page";
import { sanitizeEntityIndexQuery } from "./sanitize-query";

const entitySearchCondition = (search: string | undefined): SQL | undefined => {
  if (!search) return undefined;
  const searchPattern = `%${search}%`;

  return sql`(
    ${entities.name} ILIKE ${searchPattern}
    OR EXISTS (
      SELECT 1
      FROM ${entityAliases} AS alias_search
      WHERE alias_search.entity_id = ${entities.id}
        AND alias_search.alias ILIKE ${searchPattern}
    )
  )`;
};

const completedEntityRunCondition = and(
  eq(articleEntities.runId, entityExtractionRuns.id),
  eq(entityExtractionRuns.status, "completed"),
);

export async function getEntities(searchParams: URLSearchParams) {
  const params = sanitizeEntityIndexQuery(searchParams);
  const conditions: SQL[] = [isNull(entities.mergedIntoEntityId)];
  const searchCondition = entitySearchCondition(params.search);
  if (searchCondition) conditions.push(searchCondition);
  if (params.type) conditions.push(eq(entities.type, params.type));

  const articleCount = sql<number>`count(distinct ${articleEntities.articleId})`;
  const recentArticleAt = sql<Date | null>`max(${articles.publishedTime})`;
  const orderBy =
    params.sort === "articleCount"
      ? [desc(articleCount), asc(entities.name)]
      : params.sort === "recent"
        ? [desc(recentArticleAt), asc(entities.name)]
        : [asc(entities.name), asc(entities.slug)];
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalResultsQuery] = await Promise.all([
    db
      .select({
        id: entities.id,
        name: entities.name,
        slug: entities.slug,
        type: entities.type,
        articleCount,
        recentArticleAt,
      })
      .from(entities)
      .innerJoin(articleEntities, eq(articleEntities.entityId, entities.id))
      .innerJoin(entityExtractionRuns, completedEntityRunCondition)
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .where(and(...conditions))
      .groupBy(entities.id)
      .orderBy(...orderBy)
      .limit(params.pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`count(distinct ${entities.id})` })
      .from(entities)
      .innerJoin(articleEntities, eq(articleEntities.entityId, entities.id))
      .innerJoin(entityExtractionRuns, completedEntityRunCondition)
      .where(and(...conditions)),
  ]);

  const totalResults = Number(totalResultsQuery[0]?.count ?? 0);

  return {
    entities: rows.map((row) => ({
      ...row,
      articleCount: Number(row.articleCount),
    })),
    totalResults,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.ceil(totalResults / params.pageSize),
  };
}

const coverageBias = sql<string | null>`CASE
  WHEN ${sources.bias} IN ('left', 'lean-left') THEN 'left'
  WHEN ${sources.bias} = 'center' THEN 'center'
  WHEN ${sources.bias} IN ('right', 'lean-right') THEN 'right'
  ELSE NULL
END`;

const cardBiasLabels: Record<
  string,
  "Left" | "Lean Left" | "Center" | "Lean Right" | "Right"
> = {
  left: "Left",
  "lean-left": "Lean Left",
  center: "Center",
  "lean-right": "Lean Right",
  right: "Right",
};

function toIsoString(value: Date | string | null | undefined) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function getTopicPage(
  slug: string,
): Promise<TopicPageResult | null> {
  const entity = await db.query.entities.findFirst({
    where: (candidate, { eq }) => eq(candidate.slug, slug),
  });
  if (!entity) return null;

  const canonical = entity.mergedIntoEntityId
    ? ((await db.query.entities.findFirst({
        where: (candidate, { eq }) =>
          eq(candidate.id, entity.mergedIntoEntityId!),
      })) ?? entity)
    : entity;
  const entityCondition = and(
    eq(articleEntities.entityId, canonical.id),
    eq(entityExtractionRuns.status, "completed"),
  );
  const nineMonthsAgo = sql<Date>`now() - interval '9 months'`;
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    latestAnalysisRows,
    latestArticleRows,
    recentArticleCountRows,
    sourceRows,
    factualityRows,
    topSourceRows,
    recentArticleRows,
  ] = await Promise.all([
    db
      .select({ value: sql<Date | null>`max(${analyses.createdAt})` })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .leftJoin(analyses, eq(analyses.articleId, articles.id))
      .where(entityCondition),
    db
      .select({ value: sql<Date | null>`max(${articles.publishedTime})` })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .where(entityCondition),
    db
      .select({ value: count(sql<number>`distinct ${articles.id}`) })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .where(and(entityCondition, gte(articles.publishedTime, nineMonthsAgo))),
    db
      .selectDistinct({ id: sources.id, bias: sources.bias })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .innerJoin(sources, eq(articles.sourceId, sources.id))
      .where(entityCondition),
    db
      .select({
        bias: coverageBias,
        averageFactualScore: avg(analyses.factualScore),
        analysisCount: count(sql<number>`distinct ${analyses.id}`),
      })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .innerJoin(sources, eq(articles.sourceId, sources.id))
      .innerJoin(analyses, eq(analyses.articleId, articles.id))
      .where(
        and(
          entityCondition,
          isNotNull(analyses.factualScore),
          eq(analyses.factualScoreStatus, "completed"),
          sql`${coverageBias} IS NOT NULL`,
        ),
      )
      .groupBy(coverageBias),
    db
      .select({
        id: sources.id,
        name: sources.name,
        slug: sources.slug,
        bias: sources.bias,
        articleCount: count(sql<number>`distinct ${articles.id}`),
      })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .innerJoin(sources, eq(articles.sourceId, sources.id))
      .where(and(entityCondition, gte(articles.publishedTime, sevenDaysAgo)))
      .groupBy(sources.id)
      .orderBy(
        desc(count(sql<number>`distinct ${articles.id}`)),
        asc(sources.name),
      )
      .limit(8),
    db
      .select({
        title: articles.title,
        byline: articles.byline,
        thumbnailUrl: articles.thumbnailUrl,
        publishedAt: articles.publishedTime,
        excerpt: articles.excerpt,
        url: articles.url,
        sourceName: sources.name,
        sourceBias: sources.bias,
        slug: analyses.slug,
      })
      .from(articleEntities)
      .innerJoin(
        entityExtractionRuns,
        eq(articleEntities.runId, entityExtractionRuns.id),
      )
      .innerJoin(articles, eq(articleEntities.articleId, articles.id))
      .innerJoin(sources, eq(articles.sourceId, sources.id))
      .leftJoin(analyses, eq(analyses.articleId, articles.id))
      .where(entityCondition)
      .orderBy(desc(articles.publishedTime), desc(articles.createdAt))
      .limit(9),
  ]);

  const sourcesByBias: Record<TopicCoverageBias, number> = {
    left: 0,
    center: 0,
    right: 0,
  };
  for (const source of sourceRows) {
    if (source.bias === "left" || source.bias === "lean-left") {
      sourcesByBias.left += 1;
    } else if (source.bias === "center") {
      sourcesByBias.center += 1;
    } else if (source.bias === "right" || source.bias === "lean-right") {
      sourcesByBias.right += 1;
    }
  }

  const factualityCandidates = factualityRows
    .filter(
      (row): row is typeof row & { bias: TopicCoverageBias } =>
        row.bias === "left" || row.bias === "center" || row.bias === "right",
    )
    .map((row) => ({
      bias: row.bias,
      averageFactualScore: Number(row.averageFactualScore),
      analysisCount: Number(row.analysisCount),
    }))
    .sort(
      (a, b) =>
        b.averageFactualScore - a.averageFactualScore ||
        b.analysisCount - a.analysisCount,
    );

  const recentArticles: TopicArticle[] = recentArticleRows.map((row) => ({
    source: {
      name: row.sourceName,
      bias: cardBiasLabels[row.sourceBias] ?? null,
    },
    article: {
      title: row.title,
      byline: row.byline,
      thumbnailUrl: row.thumbnailUrl,
      publishedAt: row.publishedAt.toISOString(),
      excerpt: row.excerpt,
      url: row.url,
    },
    slug: row.slug,
  }));

  return {
    entity: {
      id: canonical.id,
      name: canonical.name,
      slug: canonical.slug,
      type: canonical.type,
    },
    redirectFrom: entity.id === canonical.id ? null : entity.slug,
    latestAnalysisAt: toIsoString(latestAnalysisRows[0]?.value),
    latestArticlePublishedAt: toIsoString(latestArticleRows[0]?.value),
    articlesLast9Months: Number(recentArticleCountRows[0]?.value ?? 0),
    coverage: {
      totalSources: sourceRows.length,
      sourcesByBias,
    },
    mostFactualGroup: factualityCandidates[0] ?? null,
    topSources: topSourceRows.map((source) => ({
      ...source,
      bias: cardBiasLabels[source.bias] ?? null,
      articleCount: Number(source.articleCount),
    })),
    recentArticles,
  };
}
