"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type {
  EntityIndexSort,
  EntityType,
} from "@/app/_lib/types/entities";

type TopicType = EntityType | "all";

type TopicsContextValue = {
  page: number;
  search: string;
  sort: EntityIndexSort;
  type: TopicType;
  saveSearch: (search: string) => void;
  setPage: (page: number) => void;
  setSort: (sort: EntityIndexSort) => void;
  setType: (type: TopicType) => void;
};

const TopicsContext = createContext<TopicsContextValue | null>(null);

export function TopicsProvider({
  children,
  initialPage,
  initialSearch,
  initialSort,
  initialType,
}: {
  children: ReactNode;
  initialPage: number;
  initialSearch: string;
  initialSort: EntityIndexSort;
  initialType: TopicType;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [page, setCurrentPage] = useState(initialPage);
  const [search, setSearch] = useState(initialSearch);
  const [sort, setCurrentSort] = useState(initialSort);
  const [type, setCurrentType] = useState<TopicType>(initialType);

  const updateUrl = useCallback(
    (nextSearch: string, nextType: TopicType, nextSort: EntityIndexSort, nextPage: number) => {
      const params = new URLSearchParams();
      if (nextSearch) params.set("q", nextSearch);
      if (nextType !== "all") params.set("type", nextType);
      if (nextSort !== "articleCount") params.set("sort", nextSort);
      if (nextPage > 1) params.set("page", String(nextPage));

      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const saveSearch = useCallback(
    (nextSearch: string) => {
      setSearch(nextSearch);
      setCurrentPage(1);
      updateUrl(nextSearch, type, sort, 1);
    },
    [sort, type, updateUrl],
  );

  const setType = useCallback(
    (nextType: TopicType) => {
      setCurrentType(nextType);
      setCurrentPage(1);
      updateUrl(search, nextType, sort, 1);
    },
    [search, sort, updateUrl],
  );

  const setSort = useCallback(
    (nextSort: EntityIndexSort) => {
      setCurrentSort(nextSort);
      setCurrentPage(1);
      updateUrl(search, type, nextSort, 1);
    },
    [search, type, updateUrl],
  );

  const setPage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1) return;
      window.scrollTo({ top: 0, behavior: "smooth" });
      setCurrentPage(nextPage);
      updateUrl(search, type, sort, nextPage);
    },
    [search, sort, type, updateUrl],
  );

  const value = useMemo(
    () => ({
      page,
      search,
      sort,
      type,
      saveSearch,
      setPage,
      setSort,
      setType,
    }),
    [page, saveSearch, search, setPage, setSort, setType, sort, type],
  );

  return <TopicsContext.Provider value={value}>{children}</TopicsContext.Provider>;
}

export function useTopics() {
  const context = useContext(TopicsContext);
  if (!context) {
    throw new Error("useTopics must be used within TopicsProvider.");
  }
  return context;
}
