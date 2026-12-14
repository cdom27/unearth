import { randomUUID } from "node:crypto";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
} from "drizzle-orm";
import { db, neonSql } from "@/app/_lib/db/client";
import {
  articles,
  analyses,
  emailDigestDeliveries,
  emailDigestItemEntities,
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

const FREQUENCY_MILLISECONDS: Record<DigestFrequency, number> = {
  daily: 24 * 60 * 60 * 1000,
  every_three_days: 3 * 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

const FRESHNESS_MILLISECONDS: Record<DigestFrequency, number> = {
  daily: 3 * 24 * 60 * 60 * 1000,
  every_three_days: 7 * 24 * 60 * 60 * 1000,
  weekly: 14 * 24 * 60 * 60 * 1000,
};

const FRESHNESS_LABELS: Record<DigestFrequency, string> = {
  daily: "the last 3 days",
  every_three_days: "the last 7 days",
  weekly: "the last 14 days",
};

const IDEMPOTENCY_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const MAX_DELIVERY_ATTEMPTS_PER_RUN = 3;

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
  await db.delete(followedEntities).where(eq(followedEntities.userId, userId));
  if (uniqueEntityIds.length) {
    await db
      .insert(followedEntities)
      .values(uniqueEntityIds.map((entityId) => ({ userId, entityId })));
  }

  await neonSql`
    UPDATE email_digest_items AS items
    SET status = 'removed'
    WHERE items.user_id = ${userId}
      AND items.status = 'pending'
      AND NOT EXISTS (
        SELECT 1
        FROM email_digest_item_entities AS matches
        INNER JOIN followed_entities AS follows
          ON follows.entity_id = matches.entity_id
          AND follows.user_id = items.user_id
        WHERE matches.item_id = items.id
      )
  `;

  if (uniqueEntityIds.length) {
    const freshnessMs = FRESHNESS_MILLISECONDS[frequency];
    await neonSql`
      WITH candidate_matches AS MATERIALIZED (
        SELECT DISTINCT follows.user_id, article_entities.entity_id, article_entities.article_id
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
          AND articles.published_time >= now() - (${freshnessMs}::bigint * interval '1 millisecond')
          AND articles.published_time <= now()
      )
      INSERT INTO email_digest_items (user_id, article_id)
      SELECT DISTINCT user_id, article_id FROM candidate_matches
      ON CONFLICT (user_id, article_id) DO UPDATE
        SET status = 'pending', created_at = now()
        WHERE email_digest_items.status IN ('removed', 'expired')
    `;
    await neonSql`
      WITH candidate_matches AS MATERIALIZED (
        SELECT DISTINCT follows.user_id, article_entities.entity_id, article_entities.article_id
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
          AND articles.published_time >= now() - (${freshnessMs}::bigint * interval '1 millisecond')
          AND articles.published_time <= now()
      )
      INSERT INTO email_digest_item_entities (item_id, entity_id)
      SELECT items.id, matches.entity_id
      FROM candidate_matches AS matches
      INNER JOIN email_digest_items AS items
        ON items.user_id = matches.user_id
        AND items.article_id = matches.article_id
      ON CONFLICT (item_id, entity_id) DO NOTHING
    `;
  }
}

export async function queueEmailDigestItems(articleId: string) {
  await neonSql`
    WITH candidate_matches AS MATERIALIZED (
      SELECT DISTINCT follows.user_id, article_entities.entity_id, article_entities.article_id
      FROM article_entities
      INNER JOIN entity_extraction_runs
        ON entity_extraction_runs.id = article_entities.run_id
        AND entity_extraction_runs.status = 'completed'
      INNER JOIN followed_entities AS follows
        ON follows.entity_id = article_entities.entity_id
      INNER JOIN email_digest_preferences AS preferences
        ON preferences.user_id = follows.user_id
      INNER JOIN articles
        ON articles.id = article_entities.article_id
      WHERE article_entities.article_id = ${articleId}::uuid
        AND articles.published_time_is_known = true
        AND articles.published_time <= now()
        AND articles.published_time >= now() - (
          CASE preferences.frequency
            WHEN 'daily' THEN ${FRESHNESS_MILLISECONDS.daily}
            WHEN 'every_three_days' THEN ${FRESHNESS_MILLISECONDS.every_three_days}
            WHEN 'weekly' THEN ${FRESHNESS_MILLISECONDS.weekly}
          END::bigint * interval '1 millisecond'
        )
    )
    INSERT INTO email_digest_items (user_id, article_id)
    SELECT DISTINCT user_id, article_id FROM candidate_matches
    ON CONFLICT (user_id, article_id) DO UPDATE
      SET status = 'pending', created_at = now()
      WHERE email_digest_items.status IN ('removed', 'expired')
  `;
  await neonSql`
    WITH candidate_matches AS MATERIALIZED (
      SELECT DISTINCT follows.user_id, article_entities.entity_id, article_entities.article_id
      FROM article_entities
      INNER JOIN entity_extraction_runs
        ON entity_extraction_runs.id = article_entities.run_id
        AND entity_extraction_runs.status = 'completed'
      INNER JOIN followed_entities AS follows
        ON follows.entity_id = article_entities.entity_id
      INNER JOIN email_digest_preferences AS preferences
        ON preferences.user_id = follows.user_id
      INNER JOIN articles
        ON articles.id = article_entities.article_id
      WHERE article_entities.article_id = ${articleId}::uuid
        AND articles.published_time_is_known = true
        AND articles.published_time <= now()
        AND articles.published_time >= now() - (
          CASE preferences.frequency
            WHEN 'daily' THEN ${FRESHNESS_MILLISECONDS.daily}
            WHEN 'every_three_days' THEN ${FRESHNESS_MILLISECONDS.every_three_days}
            WHEN 'weekly' THEN ${FRESHNESS_MILLISECONDS.weekly}
          END::bigint * interval '1 millisecond'
        )
    )
    INSERT INTO email_digest_item_entities (item_id, entity_id)
    SELECT items.id, matches.entity_id
    FROM candidate_matches AS matches
    INNER JOIN email_digest_items AS items
      ON items.user_id = matches.user_id
      AND items.article_id = matches.article_id
    ON CONFLICT (item_id, entity_id) DO NOTHING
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

type PendingDigestArticle = {
  ids: string[];
  title: string;
  url: string;
  publishedTime: Date;
  slug: string | null;
  entities: Map<string, { name: string; slug: string }>;
};

function buildDigestBodies(
  articlesById: Map<string, PendingDigestArticle>,
  frequency: DigestFrequency,
) {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ?? "https://unearth.news"
  ).replace(/\/$/, "");
  const digestArticles = [...articlesById.values()];
  const htmlItems = digestArticles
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
  return {
    digestArticles,
    textBody: `Recent articles about topics you follow from ${FRESHNESS_LABELS[frequency]}:\n\n${textItems}`,
    htmlBody: `<h1>Your Unearth topic digest</h1><p>Recent articles about topics you follow from ${FRESHNESS_LABELS[frequency]}:</p><ul>${htmlItems}</ul>`,
  };
}

async function attemptDigestDelivery(
  delivery: typeof emailDigestDeliveries.$inferSelect,
) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    await db
      .update(emailDigestDeliveries)
      .set({ lastError: "Resend is not configured", updatedAt: new Date() })
      .where(eq(emailDigestDeliveries.id, delivery.id));
    return "failed" as const;
  }

  for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS_PER_RUN; attempt += 1) {
    const attemptedAt = new Date();
    await db
      .update(emailDigestDeliveries)
      .set({
        attempts: delivery.attempts + attempt,
        lastAttemptAt: attemptedAt,
        lastError: null,
        updatedAt: attemptedAt,
      })
      .where(eq(emailDigestDeliveries.id, delivery.id));

    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": delivery.idempotencyKey,
        },
        body: JSON.stringify({
          from: "Unearth News <accounts@unearth.news>",
          to: [delivery.recipientEmail],
          subject: delivery.subject,
          text: delivery.textBody,
          html: delivery.htmlBody,
        }),
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message.slice(0, 1000)
          : "Email request failed";
      await db
        .update(emailDigestDeliveries)
        .set({ lastError: message, updatedAt: new Date() })
        .where(eq(emailDigestDeliveries.id, delivery.id));
      if (attempt < MAX_DELIVERY_ATTEMPTS_PER_RUN) continue;
      console.error("Unable to send topic digest:", delivery.userId, message);
      return "failed" as const;
    }

    if (!response.ok) {
      const responseBody = (await response.text()).slice(0, 800);
      const message = `Resend request failed (${response.status}): ${responseBody}`;
      if (
        response.status === 409 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        await db
          .update(emailDigestDeliveries)
          .set({ lastError: message, updatedAt: new Date() })
          .where(eq(emailDigestDeliveries.id, delivery.id));
        if (attempt < MAX_DELIVERY_ATTEMPTS_PER_RUN) continue;
      } else {
        await neonSql`
          WITH failed_delivery AS (
            UPDATE email_digest_deliveries
          SET status = 'failed', last_error = ${message}, recipient_email = '',
            subject = '', text_body = '', html_body = '', updated_at = now()
            WHERE id = ${delivery.id}::uuid
            RETURNING id
          )
          UPDATE email_digest_items
          SET status = 'pending', delivery_id = NULL
          WHERE delivery_id IN (SELECT id FROM failed_delivery)
        `;
      }
      console.error("Unable to send topic digest:", delivery.userId, message);
      return "failed" as const;
    }

    let providerMessageId: string | null = null;
    try {
      const body = (await response.json()) as { id?: unknown };
      if (typeof body.id === "string") providerMessageId = body.id;
    } catch {
      // The successful HTTP status still means Resend accepted the message.
    }

    const sentAt = new Date();
    await neonSql`
      WITH sent_delivery AS (
        UPDATE email_digest_deliveries
        SET status = 'sent', provider_message_id = ${providerMessageId},
          sent_at = ${sentAt}, last_error = NULL, recipient_email = '',
          subject = '', text_body = '', html_body = '', updated_at = ${sentAt}
        WHERE id = ${delivery.id}::uuid AND status = 'sending'
        RETURNING id, user_id
      ), sent_items AS (
        UPDATE email_digest_items
        SET status = 'sent', sent_at = ${sentAt}
        WHERE delivery_id IN (SELECT id FROM sent_delivery)
          AND status = 'sending'
        RETURNING user_id
      )
      UPDATE email_digest_preferences AS preferences
      SET last_sent_at = ${sentAt}, updated_at = ${sentAt}
      FROM sent_delivery
      WHERE preferences.user_id = sent_delivery.user_id
    `;
    return "sent" as const;
  }

  return "failed" as const;
}

export async function sendDueEmailDigests() {
  const users = await neonSql`
    SELECT preferences.user_id AS "userId", preferences.frequency,
      preferences.last_sent_at AS "lastSentAt", users.email
    FROM email_digest_preferences AS preferences
    INNER JOIN "user" AS users ON users.id = preferences.user_id
    WHERE users.email_verified = true
      AND (
        EXISTS (
          SELECT 1 FROM email_digest_items AS items
          WHERE items.user_id = preferences.user_id AND items.status = 'pending'
        )
        OR EXISTS (
          SELECT 1 FROM email_digest_deliveries AS deliveries
          WHERE deliveries.user_id = preferences.user_id AND deliveries.status = 'sending'
        )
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
    if (now - new Date(user.lastSentAt).getTime() < FREQUENCY_MILLISECONDS[user.frequency])
      continue;

    let delivery = await db.query.emailDigestDeliveries.findFirst({
      where: (row, { and, eq }) =>
        and(eq(row.userId, user.userId), eq(row.status, "sending")),
      orderBy: (row, { asc }) => [asc(row.createdAt)],
    });

    if (delivery) {
      const lastAttempt = delivery.lastAttemptAt ?? delivery.createdAt;
      if (now - lastAttempt.getTime() >= IDEMPOTENCY_RETRY_WINDOW_MS) {
        await neonSql`
          WITH unknown_delivery AS (
            UPDATE email_digest_deliveries
            SET status = 'unknown',
              last_error = 'Delivery outcome unknown after the provider idempotency window',
              recipient_email = '', subject = '', text_body = '', html_body = '',
              updated_at = now()
            WHERE id = ${delivery.id}::uuid AND status = 'sending'
            RETURNING id
          )
          UPDATE email_digest_items
          SET status = 'unknown'
          WHERE delivery_id IN (SELECT id FROM unknown_delivery)
        `;
        failed += 1;
        continue;
      }
      const result = await attemptDigestDelivery(delivery);
      if (result === "sent") sent += 1;
      else failed += 1;
      continue;
    }

    const dispatchedAt = new Date(now);
    const freshnessMs = FRESHNESS_MILLISECONDS[user.frequency];
    const cutoff = new Date(now - freshnessMs);
    await neonSql`
      UPDATE email_digest_items AS items
      SET status = 'expired'
      FROM articles
      WHERE items.article_id = articles.id
        AND items.user_id = ${user.userId}
        AND items.status = 'pending'
        AND (
          articles.published_time_is_known = false
          OR articles.published_time < ${cutoff}
          OR articles.published_time > ${dispatchedAt}
        )
    `;

    const pending = await db
      .select({
        id: emailDigestItems.id,
        articleId: articles.id,
        articleTitle: articles.title,
        articleUrl: articles.url,
        articlePublishedTime: articles.publishedTime,
        articleSlug: analyses.slug,
        entityName: entities.name,
        entitySlug: entities.slug,
      })
      .from(emailDigestItems)
      .innerJoin(articles, eq(emailDigestItems.articleId, articles.id))
      .innerJoin(
        emailDigestItemEntities,
        eq(emailDigestItemEntities.itemId, emailDigestItems.id),
      )
      .innerJoin(
        followedEntities,
        and(
          eq(followedEntities.entityId, emailDigestItemEntities.entityId),
          eq(followedEntities.userId, emailDigestItems.userId),
        ),
      )
      .innerJoin(entities, eq(emailDigestItemEntities.entityId, entities.id))
      .leftJoin(analyses, eq(analyses.articleId, articles.id))
      .where(
        and(
          eq(emailDigestItems.userId, user.userId),
          eq(emailDigestItems.status, "pending"),
          eq(articles.publishedTimeIsKnown, true),
          gte(articles.publishedTime, cutoff),
          lte(articles.publishedTime, dispatchedAt),
        ),
      )
      .orderBy(desc(articles.publishedTime));
    if (!pending.length) continue;

    const articlesById = new Map<string, PendingDigestArticle>();
    for (const item of pending) {
      const existing = articlesById.get(item.articleId);
      if (existing) {
        if (!existing.ids.includes(item.id)) existing.ids.push(item.id);
        existing.entities.set(item.entitySlug, {
          name: item.entityName,
          slug: item.entitySlug,
        });
      } else {
        articlesById.set(item.articleId, {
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

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      failed += 1;
      continue;
    }

    const { digestArticles, textBody, htmlBody } = buildDigestBodies(
      articlesById,
      user.frequency,
    );
    const deliveryId = randomUUID();
    const [createdDelivery] = await db
      .insert(emailDigestDeliveries)
      .values({
        id: deliveryId,
        userId: user.userId,
        idempotencyKey: `topic-digest/${deliveryId}`,
        recipientEmail: user.email,
        subject: "Your Unearth topic digest",
        textBody,
        htmlBody,
      })
      .returning();
    if (!createdDelivery) {
      failed += 1;
      continue;
    }

    const itemIds = digestArticles.flatMap((item) => item.ids);
    const claimed = await db
      .update(emailDigestItems)
      .set({ status: "sending", deliveryId })
      .where(
        and(
          inArray(emailDigestItems.id, itemIds),
          eq(emailDigestItems.status, "pending"),
        ),
      )
      .returning({ id: emailDigestItems.id });
    if (claimed.length !== itemIds.length) {
      await db
        .update(emailDigestItems)
        .set({ status: "pending", deliveryId: null })
        .where(eq(emailDigestItems.deliveryId, deliveryId));
      await db
        .delete(emailDigestDeliveries)
        .where(eq(emailDigestDeliveries.id, deliveryId));
      continue;
    }

    const result = await attemptDigestDelivery(createdDelivery);
    if (result === "sent") sent += 1;
    else failed += 1;
  }

  return { sent, failed };
}
