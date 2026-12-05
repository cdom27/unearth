import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db, neonSql } from "@/app/_lib/db/client";
import {
  articleEntities,
  ENTITY_TYPES,
  type EntityType,
  entities,
  entityAliases,
  entityExtractionRuns,
} from "@/app/_lib/db/schema";
import { anthropic } from "./utils/ai/anthropic/anthropic";
import { slugifyBase } from "./utils/slugify";
import { queueEmailDigestItems } from "@/app/_lib/email-digest";

const MODEL = "claude-haiku-4-5" as const;
const MAX_TEXT_LENGTH = 18_000;
type Candidate = {
  name: string;
  type: EntityType;
  mention: string;
  confidence: number;
};
const normalize = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export async function enqueueEntityExtraction(articleId: string, analysisJobId: string) {
  const existing = await db.query.entityExtractionRuns.findFirst({ where: (r, { eq }) => eq(r.articleId, articleId) });
  if (existing) return existing.id;
  const [run] = await db.insert(entityExtractionRuns).values({ articleId, analysisJobId }).returning({ id: entityExtractionRuns.id });
  return run?.id;
}

async function resolveEntity(candidate: Candidate) {
  const normalizedName = normalize(candidate.name);
  if (!normalizedName) return null;
  const exact = await db.query.entities.findFirst({ where: (e, { and, eq, isNull }) => and(eq(e.normalizedName, normalizedName), eq(e.type, candidate.type), isNull(e.mergedIntoEntityId)) });
  if (exact) return exact;

  const [aliasMatch] = await db
    .select({ entity: entities })
    .from(entityAliases)
    .innerJoin(entities, eq(entityAliases.entityId, entities.id))
    .where(
      and(
        eq(entityAliases.normalizedAlias, normalizedName),
        eq(entities.type, candidate.type),
        isNull(entities.mergedIntoEntityId),
      ),
    )
    .limit(1);
  if (aliasMatch) return aliasMatch.entity;

  const baseSlug = slugifyBase(candidate.name) || "entity";
  const disambiguator = createHash("sha256")
    .update(`${candidate.type}:${normalizedName}`)
    .digest("hex");
  const slugCandidates = [
    baseSlug,
    `${baseSlug}-${disambiguator.slice(0, 6)}`,
    `${baseSlug}-${disambiguator}`,
  ];

  for (const slug of slugCandidates) {
    const [created] = await db
      .insert(entities)
      .values({
        name: candidate.name.trim(),
        normalizedName,
        slug,
        type: candidate.type,
      })
      .onConflictDoNothing()
      .returning();
    if (created) return created;

    const matchingEntity = await db.query.entities.findFirst({
      where: (e, { and, eq, isNull }) =>
        and(
          eq(e.normalizedName, normalizedName),
          eq(e.type, candidate.type),
          isNull(e.mergedIntoEntityId),
        ),
    });
    if (matchingEntity) return matchingEntity;
  }

  throw new Error(`Unable to allocate a unique slug for ${candidate.name}`);
}

async function rememberAlias(entityId: string, value: string) {
  const normalizedAlias = normalize(value);
  if (!normalizedAlias) return;
  await db
    .insert(entityAliases)
    .values({ entityId, alias: value.trim(), normalizedAlias })
    .onConflictDoNothing();
}

async function executeRun(run: typeof entityExtractionRuns.$inferSelect) {
  try {
    const article = await db.query.articles.findFirst({ where: (a, { eq }) => eq(a.id, run.articleId) });
    if (!article) throw new Error("Article not found");
    const text = `${article.title}\n\n${article.textContent.slice(0, MAX_TEXT_LENGTH)}`;
    const response = await anthropic(MODEL, "entities", text);
    const value = response.data as { entities?: unknown } | null;
    if (!value || !Array.isArray(value.entities)) throw new Error("Invalid entity extraction response");
    const candidates = value.entities.filter((item): item is Candidate => {
      if (!item || typeof item !== "object") return false;
      const c = item as Record<string, unknown>;
      return (
        typeof c.name === "string" &&
        c.name.trim().length > 0 &&
        typeof c.mention === "string" &&
        c.mention.trim().length > 0 &&
        ENTITY_TYPES.includes(c.type as EntityType) &&
        typeof c.confidence === "number" &&
        Number.isFinite(c.confidence) &&
        c.confidence >= 0.55 &&
        c.confidence <= 1
      );
    });
    for (const candidate of candidates) {
      const entity = await resolveEntity(candidate);
      if (!entity) continue;
      await rememberAlias(entity.id, candidate.name);
      await rememberAlias(entity.id, candidate.mention);
      await db.insert(articleEntities).values({ runId: run.id, articleId: article.id, entityId: entity.id, mention: candidate.mention.slice(0, 500), confidence: candidate.confidence, metadata: { extractedName: candidate.name } }).onConflictDoNothing();
    }
    await db.update(entityExtractionRuns).set({ status: "completed", completedAt: new Date(), updatedAt: new Date(), metadata: { ...response.meta, candidateCount: candidates.length, inputCharacters: text.length } }).where(eq(entityExtractionRuns.id, run.id));
    try {
      await queueEmailDigestItems(article.id);
    } catch (error) {
      console.error("Unable to queue topic digest notifications:", article.id, error);
    }
  } catch (error) {
    console.error("Entity extraction failed:", run.id, error);
    await db.update(entityExtractionRuns).set({ status: "failed", completedAt: new Date(), updatedAt: new Date(), error: error instanceof Error ? error.message.slice(0, 1000) : "Entity extraction failed" }).where(eq(entityExtractionRuns.id, run.id));
  }
}

export async function processEntityExtractionQueue() {
  while (true) {
    const rows = await neonSql`UPDATE entity_extraction_runs SET status = 'running', model = ${MODEL}, attempts = attempts + 1, started_at = now(), updated_at = now(), error = NULL WHERE id = (SELECT id FROM entity_extraction_runs WHERE status = 'queued' ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`;
    if (!rows[0]) return;
    await processClaimedRun(String((rows[0] as { id: string }).id));
  }
}

async function processClaimedRun(id: string) {
  // The SQL worker has already claimed this run with SKIP LOCKED.
  const [run] = await db.query.entityExtractionRuns.findMany({ where: (r, { eq }) => eq(r.id, id), limit: 1 });
  if (!run) return;
  await executeRun(run);
}

export async function getEntityRun(id: string) {
  const run = await db.query.entityExtractionRuns.findFirst({ where: (r, { eq }) => eq(r.id, id) });
  if (!run) return null;
  const links = await db.select({ entity: entities, articleEntity: articleEntities }).from(articleEntities).innerJoin(entities, eq(articleEntities.entityId, entities.id)).where(eq(articleEntities.runId, id));
  return { ...run, entities: links.map(({ entity, articleEntity }) => ({ ...entity, mention: articleEntity.mention, confidence: articleEntity.confidence, associationMetadata: articleEntity.metadata })) };
}

export async function getArticleEntityRuns(articleId: string) {
  return db.select().from(entityExtractionRuns).where(eq(entityExtractionRuns.articleId, articleId)).orderBy(entityExtractionRuns.createdAt);
}
