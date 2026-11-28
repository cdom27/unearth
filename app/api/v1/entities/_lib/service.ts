import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/app/_lib/db/client";
import {
  articleEntities,
  articles,
  entities,
  entityAliases,
  entityExtractionRuns,
  sources,
} from "@/app/_lib/db/schema";
import {
  sanitizeEntityArticleQuery,
  sanitizeEntityIndexQuery,
  type EntityArticleQuery,
} from "./sanitize-query";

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

function buildArticleConditions(
  entityId: string,
  params?: EntityArticleQuery,
): SQL[] {
  const conditions: SQL[] = [
    eq(articleEntities.entityId, entityId),
    eq(entityExtractionRuns.status, "completed"),
  ];

  if (params?.sources?.length) {
    conditions.push(inArray(sources.slug, params.sources));
  }
  if (params?.biases?.length) {
    conditions.push(inArray(sources.bias, params.biases));
  }
  if (params?.factualReporting?.length) {
    conditions.push(
      inArray(sources.factualReporting, params.factualReporting),
    );
  }
  if (params?.credibilities?.length) {
    conditions.push(inArray(sources.credibility, params.credibilities));
  }

  return conditions;
}

type RatingDimension = "bias" | "factualReporting" | "credibility";
type RatingColumn =
  | typeof sources.bias
  | typeof sources.factualReporting
  | typeof sources.credibility;

async function getRatingBreakdown(
  entityId: string,
  dimension: RatingDimension,
  column: RatingColumn,
) {
  const rows = await db
    .select({
      value: column,
      sourceCount: sql<number>`count(distinct ${sources.id})`,
      articleCount: sql<number>`count(distinct ${articles.id})`,
    })
    .from(articleEntities)
    .innerJoin(
      entityExtractionRuns,
      eq(articleEntities.runId, entityExtractionRuns.id),
    )
    .innerJoin(articles, eq(articleEntities.articleId, articles.id))
    .innerJoin(sources, eq(articles.sourceId, sources.id))
    .where(
      and(
        eq(articleEntities.entityId, entityId),
        eq(entityExtractionRuns.status, "completed"),
      ),
    )
    .groupBy(column)
    .orderBy(asc(column));

  return {
    dimension,
    categories: rows.map((row) => ({
      value: row.value ?? "Unknown",
      sourceCount: Number(row.sourceCount),
      articleCount: Number(row.articleCount),
    })),
  };
}

export async function getEntity(
  slug: string,
  searchParams: URLSearchParams,
) {
  const entity = await db.query.entities.findFirst({
    where: (candidate, { eq }) => eq(candidate.slug, slug),
  });
  if (!entity) return null;

  const canonical = entity.mergedIntoEntityId
    ? (await db.query.entities.findFirst({
        where: (candidate, { eq }) =>
          eq(candidate.id, entity.mergedIntoEntityId!),
      })) ?? entity
    : entity;
  const params = sanitizeEntityArticleQuery(searchParams);
  const conditions = buildArticleConditions(canonical.id, params);
  const allArticleConditions = buildArticleConditions(canonical.id);
  const offset = (params.page - 1) * params.pageSize;
  const orderBy =
    params.sort === "oldest"
      ? [asc(articles.publishedTime), asc(articles.id)]
      : [desc(articles.publishedTime), desc(articles.id)];

  const [
    rows,
    matchingArticlesQuery,
    totalArticlesQuery,
    bias,
    factualReporting,
    credibility,
  ] =
    await Promise.all([
      db
        .selectDistinct({
          articleId: articles.id,
          title: articles.title,
          runId: entityExtractionRuns.id,
          url: articles.url,
          publishedTime: articles.publishedTime,
          sourceName: sources.name,
          sourceSlug: sources.slug,
          sourceBias: sources.bias,
          factualReporting: sources.factualReporting,
          credibility: sources.credibility,
          mention: articleEntities.mention,
          confidence: articleEntities.confidence,
        })
        .from(articleEntities)
        .innerJoin(
          entityExtractionRuns,
          eq(articleEntities.runId, entityExtractionRuns.id),
        )
        .innerJoin(articles, eq(articleEntities.articleId, articles.id))
        .innerJoin(sources, eq(articles.sourceId, sources.id))
        .where(and(...conditions))
        .orderBy(...orderBy)
        .limit(params.pageSize)
        .offset(offset),
      db
        .select({ count: sql<number>`count(distinct ${articles.id})` })
        .from(articleEntities)
        .innerJoin(
          entityExtractionRuns,
          eq(articleEntities.runId, entityExtractionRuns.id),
        )
        .innerJoin(articles, eq(articleEntities.articleId, articles.id))
        .innerJoin(sources, eq(articles.sourceId, sources.id))
        .where(and(...conditions)),
      db
        .select({ count: sql<number>`count(distinct ${articles.id})` })
        .from(articleEntities)
        .innerJoin(
          entityExtractionRuns,
          eq(articleEntities.runId, entityExtractionRuns.id),
        )
        .innerJoin(articles, eq(articleEntities.articleId, articles.id))
        .innerJoin(sources, eq(articles.sourceId, sources.id))
        .where(and(...allArticleConditions)),
      getRatingBreakdown(canonical.id, "bias", sources.bias),
      getRatingBreakdown(
        canonical.id,
        "factualReporting",
        sources.factualReporting,
      ),
      getRatingBreakdown(canonical.id, "credibility", sources.credibility),
    ]);

  const totalArticles = Number(totalArticlesQuery[0]?.count ?? 0);
  const matchingArticleCount = Number(matchingArticlesQuery[0]?.count ?? 0);

  return {
    entity: canonical,
    redirectFrom: entity.id === canonical.id ? null : entity.slug,
    totalArticles,
    sourceRatings: {
      bias: bias.categories,
      factualReporting: factualReporting.categories,
      credibility: credibility.categories,
    },
    articles: rows,
    matchingArticleCount,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.ceil(matchingArticleCount / params.pageSize),
    sort: params.sort,
  };
}
