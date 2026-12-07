import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
} from "drizzle-orm";
import { db, neonSql } from "@/app/_lib/db/client";
import {
  articles,
  analyses,
  emailDigestItems,
  emailDigestPreferences,
  entities,
  followedEntities,
} from "@/app/_lib/db/schema";

export const DIGEST_FREQUENCIES = [
  "daily",
  "every_three_days",
  "weekly",
] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export async function getEmailDigestSettings(userId: string) {
  const [preference, follows] = await Promise.all([
    db.query.emailDigestPreferences.findFirst({
      where: (row, { eq }) => eq(row.userId, userId),
    }),
    db
      .select({
        id: entities.id,
        name: entities.name,
        slug: entities.slug,
        type: entities.type,
      })
      .from(followedEntities)
      .innerJoin(entities, eq(followedEntities.entityId, entities.id))
      .where(eq(followedEntities.userId, userId)),
  ]);
  return {
    frequency: preference?.frequency ?? "every_three_days",
    entities: follows,
  };
}

export async function saveEmailDigestSettings(
  userId: string,
  frequency: DigestFrequency,
  entityIds: string[],
) {
  const uniqueEntityIds = [...new Set(entityIds)];
  if (uniqueEntityIds.length > 50)
    throw new Error("You can follow up to 50 entities");

  const available = uniqueEntityIds.length
    ? await db
        .select({ id: entities.id })
        .from(entities)
        .where(
          and(
            inArray(entities.id, uniqueEntityIds),
            isNull(entities.mergedIntoEntityId),
          ),
        )
    : [];
  const availableIds = new Set(available.map((entity) => entity.id));
  if (uniqueEntityIds.some((id) => !availableIds.has(id))) {
    throw new Error("One or more selected entities are unavailable");
  }

  await db
    .insert(emailDigestPreferences)
    .values({ userId, frequency })
    .onConflictDoUpdate({
      target: emailDigestPreferences.userId,
      set: { frequency, updatedAt: new Date() },
    });
  await db
    .update(emailDigestItems)
    .set({ sentAt: new Date() })
    .where(
      and(
        eq(emailDigestItems.userId, userId),
        isNull(emailDigestItems.sentAt),
        uniqueEntityIds.length
          ? notInArray(emailDigestItems.entityId, uniqueEntityIds)
          : undefined,
      ),
    );
  await db.delete(followedEntities).where(eq(followedEntities.userId, userId));
  if (uniqueEntityIds.length) {
    await db
      .insert(followedEntities)
      .values(uniqueEntityIds.map((entityId) => ({ userId, entityId })));

    const windowMs = FREQUENCY_MILLISECONDS[frequency];
    await neonSql`
      INSERT INTO email_digest_items (user_id, entity_id, article_id)
      SELECT follows.user_id, article_entities.entity_id, article_entities.article_id
      FROM followed_entities AS follows
      INNER JOIN article_entities
        ON article_entities.entity_id = follows.entity_id
      INNER JOIN entity_extraction_runs
        ON entity_extraction_runs.id = article_entities.run_id
        AND entity_extraction_runs.status = 'completed'
      INNER JOIN articles
        ON articles.id = article_entities.article_id
      WHERE follows.user_id = ${userId}
        AND articles.published_time_is_known = true
        AND articles.published_time >= now() - (${windowMs}::bigint * interval '1 millisecond')
        AND articles.published_time <= now()
      ON CONFLICT (user_id, entity_id, article_id) DO NOTHING
    `;
  }
}

export async function queueEmailDigestItems(articleId: string) {
  await neonSql`
    INSERT INTO email_digest_items (user_id, entity_id, article_id)
    SELECT follows.user_id, article_entities.entity_id, article_entities.article_id
    FROM article_entities
    INNER JOIN entity_extraction_runs
      ON entity_extraction_runs.id = article_entities.run_id
      AND entity_extraction_runs.status = 'completed'
    INNER JOIN followed_entities AS follows
      ON follows.entity_id = article_entities.entity_id
    INNER JOIN email_digest_preferences AS preferences
      ON preferences.user_id = follows.user_id
    WHERE article_entities.article_id = ${articleId}::uuid
    ON CONFLICT (user_id, entity_id, article_id) DO NOTHING
  `;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const FREQUENCY_MILLISECONDS: Record<DigestFrequency, number> = {
  daily: 24 * 60 * 60 * 1000,
  every_three_days: 3 * 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

const FREQUENCY_LABELS: Record<DigestFrequency, string> = {
  daily: "the last 24 hours",
  every_three_days: "the last 3 days",
  weekly: "the last 7 days",
};

export async function sendDueEmailDigests() {
  const users = await neonSql`
    SELECT preferences.user_id AS "userId", preferences.frequency,
      preferences.last_sent_at AS "lastSentAt", users.email
    FROM email_digest_preferences AS preferences
    INNER JOIN "user" AS users ON users.id = preferences.user_id
    WHERE users.email_verified = true
      AND EXISTS (
        SELECT 1 FROM email_digest_items AS items
        WHERE items.user_id = preferences.user_id AND items.sent_at IS NULL
      )
    ORDER BY preferences.last_sent_at
    LIMIT 100
  `;
  const now = Date.now();
  let sent = 0;
  let failed = 0;

  for (const userRow of users) {
    const user = userRow as {
      userId: string;
      email: string;
      frequency: DigestFrequency;
      lastSentAt: Date | string;
    };
    const lastSentAt = new Date(user.lastSentAt).getTime();
    if (now - lastSentAt < FREQUENCY_MILLISECONDS[user.frequency]) continue;

    const cutoff = new Date(now - FREQUENCY_MILLISECONDS[user.frequency]);
    const dispatchedAt = new Date(now);

    // Retire old queued items so a later analysis cannot turn stale coverage
    // into a digest item after its recency window has passed.
    await neonSql`
      UPDATE email_digest_items AS items
      SET sent_at = ${dispatchedAt}
      FROM articles
      WHERE items.article_id = articles.id
        AND items.user_id = ${user.userId}
        AND items.sent_at IS NULL
        AND (
          articles.published_time_is_known = false
          OR articles.published_time < ${cutoff}
          OR articles.published_time > ${dispatchedAt}
        )
    `;

    const pending = await db
      .select({
        id: emailDigestItems.id,
        articleTitle: articles.title,
        articleUrl: articles.url,
        articlePublishedTime: articles.publishedTime,
        articleSlug: analyses.slug,
        entityName: entities.name,
        entitySlug: entities.slug,
      })
      .from(emailDigestItems)
      .innerJoin(articles, eq(emailDigestItems.articleId, articles.id))
      .innerJoin(entities, eq(emailDigestItems.entityId, entities.id))
      .leftJoin(analyses, eq(analyses.articleId, articles.id))
      .where(
        and(
          eq(emailDigestItems.userId, user.userId),
          isNull(emailDigestItems.sentAt),
          eq(articles.publishedTimeIsKnown, true),
          gte(articles.publishedTime, cutoff),
          lte(articles.publishedTime, dispatchedAt),
        ),
      )
      .orderBy(desc(articles.publishedTime));
    if (!pending.length) continue;

    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL ?? "https://unearth.news"
    ).replace(/\/$/, "");
    const timeframe = FREQUENCY_LABELS[user.frequency];
    const articlesById = new Map<
      string,
      {
        ids: string[];
        title: string;
        url: string;
        publishedTime: Date;
        slug: string | null;
        entities: Map<string, { name: string; slug: string }>;
      }
    >();
    for (const item of pending) {
      const existing = articlesById.get(item.articleUrl);
      if (existing) {
        existing.ids.push(item.id);
        existing.entities.set(item.entitySlug, {
          name: item.entityName,
          slug: item.entitySlug,
        });
      } else {
        articlesById.set(item.articleUrl, {
          ids: [item.id],
          title: item.articleTitle,
          url: item.articleUrl,
          publishedTime: item.articlePublishedTime,
          slug: item.articleSlug,
          entities: new Map([
            [item.entitySlug, { name: item.entityName, slug: item.entitySlug }],
          ]),
        });
      }
    }
    const digestArticles = [...articlesById.values()];
    const items = digestArticles
      .map((item) => {
        const targetUrl = item.slug
          ? `${baseUrl}/article/${encodeURIComponent(item.slug)}`
          : `${baseUrl}/analyze?url=${encodeURIComponent(item.url)}`;
        const matchedEntities = [...item.entities.values()]
          .map(
            (entity) =>
              `<a href="${escapeHtml(`${baseUrl}/topics/${encodeURIComponent(entity.slug)}`)}">${escapeHtml(entity.name)}</a>`,
          )
          .join(", ");
        const publishedDate = new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(item.publishedTime);
        const unanalyzedLabel = item.slug ? "" : " <em>Not analyzed yet</em>";
        return `<li><a href="${escapeHtml(targetUrl)}">${escapeHtml(item.title)}</a>${unanalyzedLabel}<br />${matchedEntities} · Published ${publishedDate}</li>`;
      })
      .join("");
    const textItems = digestArticles
      .map((item) => {
        const targetUrl = item.slug
          ? `${baseUrl}/article/${encodeURIComponent(item.slug)}`
          : `${baseUrl}/analyze?url=${encodeURIComponent(item.url)}`;
        const matchedEntities = [...item.entities.values()]
          .map((entity) => entity.name)
          .join(", ");
        const publishedDate = new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(item.publishedTime);
        const unanalyzedLabel = item.slug ? "" : " (not analyzed yet)";
        return `${item.title}${unanalyzedLabel} — ${matchedEntities} — Published ${publishedDate}: ${targetUrl}`;
      })
      .join("\n");
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      failed += 1;
      continue;
    }

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "Unearth News <accounts@unearth.news>",
          to: [user.email],
          subject: "Your Unearth topic digest",
          text: `Recent articles about topics you follow from ${timeframe}:\n\n${textItems}`,
          html: `<h1>Your Unearth topic digest</h1><p>Recent articles about topics you follow from ${timeframe}:</p><ul>${items}</ul>`,
        }),
      });
      if (!response.ok)
        throw new Error(`Resend request failed (${response.status})`);

      await db
        .update(emailDigestItems)
        .set({ sentAt: new Date() })
        .where(
          and(
            inArray(
              emailDigestItems.id,
              digestArticles.flatMap((item) => item.ids),
            ),
            isNull(emailDigestItems.sentAt),
          ),
        );
      await db
        .update(emailDigestPreferences)
        .set({ lastSentAt: new Date(), updatedAt: new Date() })
        .where(eq(emailDigestPreferences.userId, user.userId));
      sent += 1;
    } catch (error) {
      console.error("Unable to send topic digest:", user.userId, error);
      failed += 1;
    }
  }

  return { sent, failed };
}
