"use client";

import useEntities from "@/app/_hooks/use-entities";
import { useTopics } from "./topics-provider";
import TopicCard, { TopicCardSkeleton } from "./topic-card";

export default function TopicsGallery() {
  const { page, search, sort, type, setPage } = useTopics();
  const { error, isFetching, result } = useEntities(
    search,
    type,
    sort,
    page,
  );

  const firstResult = result.entities.length
    ? (page - 1) * result.pageSize + 1
    : 0;
  const lastResult = (page - 1) * result.pageSize + result.entities.length;
  const hasTopics = result.entities.length > 0;

  return (
    <section className="flex flex-col gap-8" aria-busy={isFetching}>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 xl:grid-cols-3">
        {isFetching && !hasTopics && !error
          ? Array.from({ length: 6 }, (_, index) => (
              <TopicCardSkeleton key={`topic-skeleton-${index}`} />
            ))
          : result.entities.map((entity) => (
              <TopicCard key={entity.id} entity={entity} />
            ))}
      </div>

      {!isFetching && !hasTopics && (
        <p className="border-t border-clay-200 pt-8 text-center text-clay-500">
          {search ? "No topics match your search." : "No topics found."}
        </p>
      )}

      {error && (
        <p className="border-t border-clay-200 pt-8 text-center text-clay-500" role="alert">
          {hasTopics ? `Unable to refresh topics: ${error}` : error}
        </p>
      )}

      <div className="flex flex-col items-center gap-4 border-t border-clay-200 pt-6 sm:flex-row sm:justify-between">
        <p className="text-sm text-clay-500">
          Showing {firstResult}–{lastResult} of {result.totalResults} topics
        </p>

        {result.totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isFetching}
              onClick={() => setPage(page - 1)}
              className="rounded-md border border-clay-200 px-4 py-2 transition-colors hover:cursor-pointer hover:bg-clay-150 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <span className="px-2 text-sm">
              Page {page} of {result.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= result.totalPages || isFetching}
              onClick={() => setPage(page + 1)}
              className="rounded-md border border-clay-200 px-4 py-2 transition-colors hover:cursor-pointer hover:bg-clay-150 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
