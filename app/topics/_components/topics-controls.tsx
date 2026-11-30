"use client";

import Search from "@/app/_components/ui/forms/search";
import ChevronDownIcon from "@/app/_components/icons/chevron-down";
import type { EntityIndexSort, EntityType } from "@/app/_lib/types/entities";
import { useTopics } from "./topics-provider";

type TopicType = EntityType | "all";

const typeOptions: Array<{ value: TopicType; label: string }> = [
  { value: "all", label: "All interests" },
  { value: "topic", label: "Topics" },
  { value: "person", label: "People" },
  { value: "place", label: "Places" },
  { value: "organization", label: "Organizations" },
  { value: "event", label: "Events" },
];

const sortOptions: Array<{ value: EntityIndexSort; label: string }> = [
  { value: "articleCount", label: "Most articles" },
  { value: "name", label: "Name" },
  { value: "recent", label: "Recently covered" },
];

export default function TopicsControls() {
  const { search, sort, type, saveSearch, setSort, setType } = useTopics();

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <Search
        value={search}
        onSearch={saveSearch}
        inputLabel="Search topics by name or alias"
        placeholder="Search topics..."
        buttonLabel="Search Topics"
      />

      <div className="flex flex-wrap items-center gap-4">
        <label htmlFor="topic-type" className="sr-only">
          Interest type
        </label>
        <div className="relative">
          <select
            id="topic-type"
            name="topic-type"
            value={type}
            onChange={(event) => setType(event.target.value as TopicType)}
            className="min-h-11 appearance-none rounded-md border border-clay-200 bg-clay-100 px-6 py-2 pr-12 text-clay-900 transition-colors duration-250 hover:cursor-pointer focus:outline-none"
          >
            {typeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-clay-900" />
        </div>

        <label htmlFor="topic-sort" className="sr-only">
          Sort topics by
        </label>
        <div className="relative">
          <select
            id="topic-sort"
            name="topic-sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as EntityIndexSort)}
            className="min-h-11 appearance-none rounded-md border border-clay-200 bg-clay-100 px-6 py-2 pr-12 text-clay-900 transition-colors duration-250 hover:cursor-pointer focus:outline-none"
          >
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-clay-900" />
        </div>
      </div>
    </div>
  );
}
