import { ENTITY_TYPES, type EntityType } from "@/app/_lib/db/schema";

const DEFAULT_PAGE = 1;
const DEFAULT_INDEX_PAGE_SIZE = 24;
const DEFAULT_ARTICLE_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 200;

const ENTITY_SORTS = ["name", "articleCount", "recent"] as const;
const ARTICLE_SORTS = ["newest", "oldest"] as const;

export type EntityIndexQuery = {
  page: number;
  pageSize: number;
  search?: string;
  type?: EntityType;
  sort: (typeof ENTITY_SORTS)[number];
};

export type EntityArticleQuery = {
  page: number;
  pageSize: number;
  sort: (typeof ARTICLE_SORTS)[number];
  sources?: string[];
  biases?: string[];
  factualReporting?: string[];
  credibilities?: string[];
};

function resolvePositiveInteger(
  value: string | null,
  fallback: number,
  maximum: number,
) {
  const parsed = value ? Number(value) : NaN;
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, maximum);
}

function parseArrayParam(value: string | null) {
  if (!value) return undefined;
  const items = value
    .split(",")
    .map((item) => item.trim().slice(0, 100))
    .filter(Boolean);
  return items.length ? items : undefined;
}

function isEntityType(value: string | null): value is EntityType {
  return value !== null && ENTITY_TYPES.includes(value as EntityType);
}

export function sanitizeEntityIndexQuery(
  searchParams: URLSearchParams,
): EntityIndexQuery {
  const sort = searchParams.get("sort");

  return {
    page: resolvePositiveInteger(
      searchParams.get("page"),
      DEFAULT_PAGE,
      Number.MAX_SAFE_INTEGER,
    ),
    pageSize: resolvePositiveInteger(
      searchParams.get("pageSize"),
      DEFAULT_INDEX_PAGE_SIZE,
      MAX_PAGE_SIZE,
    ),
    search:
      searchParams.get("q")?.trim().slice(0, MAX_SEARCH_LENGTH) || undefined,
    type: isEntityType(searchParams.get("type"))
      ? (searchParams.get("type") as EntityType)
      : undefined,
    sort: sort && ENTITY_SORTS.includes(sort as EntityIndexQuery["sort"])
      ? (sort as EntityIndexQuery["sort"])
      : "articleCount",
  };
}

export function sanitizeEntityArticleQuery(
  searchParams: URLSearchParams,
): EntityArticleQuery {
  const sort = searchParams.get("sort");

  return {
    page: resolvePositiveInteger(
      searchParams.get("page"),
      DEFAULT_PAGE,
      Number.MAX_SAFE_INTEGER,
    ),
    pageSize: resolvePositiveInteger(
      searchParams.get("pageSize"),
      DEFAULT_ARTICLE_PAGE_SIZE,
      MAX_PAGE_SIZE,
    ),
    sort: sort && ARTICLE_SORTS.includes(sort as EntityArticleQuery["sort"])
      ? (sort as EntityArticleQuery["sort"])
      : "newest",
    sources: parseArrayParam(searchParams.get("sources")),
    biases: parseArrayParam(searchParams.get("biases")),
    factualReporting: parseArrayParam(
      searchParams.get("factualReporting"),
    ),
    credibilities: parseArrayParam(searchParams.get("credibilities")),
  };
}
