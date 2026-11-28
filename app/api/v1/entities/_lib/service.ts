import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/app/_lib/db/client";
import {
  articleEntities,
  entities,
  entityAliases,
  entityExtractionRuns,
} from "@/app/_lib/db/schema";

const ENTITY_TYPES = [
  "person",
  "place",
  "organization",
  "event",
  "topic",
  "other",
] as const;

export async function getEntities(params: URLSearchParams) {
  const search = params.get("q")?.trim();
  const type = params.get("type");
  const conditions = [isNull(entities.mergedIntoEntityId)];
  if (search) {
    const searchPattern = `%${search}%`;
    conditions.push(
      sql`(
        ${entities.name} ILIKE ${searchPattern}
        OR EXISTS (
          SELECT 1
          FROM ${entityAliases} AS alias_search
          WHERE alias_search.entity_id = ${entities.id}
            AND alias_search.alias ILIKE ${searchPattern}
        )
      )`,
    );
  }
  if (ENTITY_TYPES.includes(type as (typeof ENTITY_TYPES)[number])) {
    conditions.push(eq(entities.type, type as typeof entities.$inferSelect.type));
  }
  const rows = await db
    .select({
      id: entities.id,
      name: entities.name,
      slug: entities.slug,
      type: entities.type,
      articleCount: sql<number>`count(distinct ${articleEntities.articleId})`,
    })
    .from(entities)
    .innerJoin(articleEntities, eq(articleEntities.entityId, entities.id))
    .innerJoin(
      entityExtractionRuns,
      and(
        eq(articleEntities.runId, entityExtractionRuns.id),
        eq(entityExtractionRuns.status, "completed"),
      ),
    )
    .where(and(...conditions))
    .groupBy(entities.id)
    .orderBy(asc(entities.name))
    .limit(100);
  return rows.map((row) => ({ ...row, articleCount: Number(row.articleCount) }));
}
