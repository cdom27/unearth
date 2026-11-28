import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/app/_lib/db/client";
import { articleEntities, entities, entityExtractionRuns } from "@/app/_lib/db/schema";

export async function getEntities(params: URLSearchParams) {
  const search = params.get("q")?.trim();
  const type = params.get("type");
  const conditions = [isNull(entities.mergedIntoEntityId)];
  if (search) conditions.push(sql`${entities.name} ILIKE ${`%${search}%`}`);
  if (["person", "place", "organization", "event", "other"].includes(type ?? "")) conditions.push(eq(entities.type, type as typeof entities.$inferSelect.type));
  const rows = await db.select({ id: entities.id, name: entities.name, slug: entities.slug, type: entities.type, articleCount: sql<number>`count(distinct ${articleEntities.articleId})` }).from(entities).leftJoin(articleEntities, eq(articleEntities.entityId, entities.id)).leftJoin(entityExtractionRuns, and(eq(articleEntities.runId, entityExtractionRuns.id), eq(entityExtractionRuns.status, "completed"))).where(and(...conditions)).groupBy(entities.id).orderBy(asc(entities.name)).limit(100);
  return rows.map((row) => ({ ...row, articleCount: Number(row.articleCount) }));
}
