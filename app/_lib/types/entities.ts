export type EntityType =
  | "person"
  | "place"
  | "organization"
  | "event"
  | "topic"
  | "other";

export type EntityIndexItem = {
  id: string;
  name: string;
  slug: string;
  type: EntityType;
  articleCount: number;
  recentArticleAt: string | null;
};

export type EntitiesResult = {
  entities: EntityIndexItem[];
  totalResults: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type EntityIndexSort = "name" | "articleCount" | "recent";
