"use client";

import { useCallback, useEffect, useState } from "react";
import type { ApiResponse } from "../api/_lib/build-response";
import type {
  EntitiesResult,
  EntityIndexSort,
  EntityType,
} from "../_lib/types/entities";

const PAGE_SIZE = 24;

const emptyResult = (page: number): EntitiesResult => ({
  entities: [],
  totalResults: 0,
  page,
  pageSize: PAGE_SIZE,
  totalPages: 0,
});

export default function useEntities(
  search: string,
  type: EntityType | "all",
  sort: EntityIndexSort,
  page: number,
) {
  const [isFetching, setIsFetching] = useState(true);
  const [result, setResult] = useState<EntitiesResult>(() =>
    emptyResult(page),
  );
  const [error, setError] = useState<string | null>(null);

  const fetchEntities = useCallback(async () => {
    setIsFetching(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        sort,
      });
      if (search) params.set("q", search);
      if (type !== "all") params.set("type", type);

      const response = await fetch(`/api/v1/entities?${params}`);
      const payload = (await response.json()) as ApiResponse<EntitiesResult>;

      if (!response.ok || !payload.data) {
        throw new Error(payload.message || "Unable to fetch topics.");
      }

      setResult(payload.data);
    } catch (fetchError) {
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Unable to fetch topics.",
      );
    } finally {
      setIsFetching(false);
    }
  }, [page, search, sort, type]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void fetchEntities();
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [fetchEntities]);

  return { error, fetchEntities, isFetching, result };
}
