import { and, eq } from "drizzle-orm";
import { apiResponse } from "@/app/api/_lib/build-response";
import { db } from "@/app/_lib/db/client";
import { articleEntities, articles, entityExtractionRuns, sources } from "@/app/_lib/db/schema";

export async function GET(_request: Request, context: RouteContext<"/api/v1/entities/[slug]">) {
  try {
    const { slug } = await context.params;
    const entity = await db.query.entities.findFirst({ where: (e, { eq }) => eq(e.slug, slug) });
    if (!entity) return apiResponse({ message: "Entity not found", data: null }, 404);
    let canonical = entity;
    if (entity.mergedIntoEntityId) {
      canonical = (await db.query.entities.findFirst({ where: (e, { eq }) => eq(e.id, entity.mergedIntoEntityId!) })) ?? entity;
    }
    const rows = await db.select({ articleId: articles.id, title: articles.title, runId: entityExtractionRuns.id, url: articles.url, publishedTime: articles.publishedTime, sourceName: sources.name, sourceBias: sources.bias, factualReporting: sources.factualReporting, credibility: sources.credibility, mention: articleEntities.mention, confidence: articleEntities.confidence }).from(articleEntities).innerJoin(entityExtractionRuns, eq(articleEntities.runId, entityExtractionRuns.id)).innerJoin(articles, eq(articleEntities.articleId, articles.id)).innerJoin(sources, eq(articles.sourceId, sources.id)).where(and(eq(articleEntities.entityId, canonical.id), eq(entityExtractionRuns.status, "completed"))).orderBy(articles.publishedTime);
    return apiResponse({ message: "Entity fetched", data: { entity: canonical, redirectFrom: entity.id === canonical.id ? null : entity.slug, totalArticles: rows.length, articles: rows } });
  } catch (error) {
    console.error("Unable to fetch entity:", error);
    return apiResponse({ message: "Unable to fetch entity", data: null }, 500);
  }
}
