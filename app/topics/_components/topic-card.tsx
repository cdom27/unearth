import Link from "next/link";
import type { EntityIndexItem } from "@/app/_lib/types/entities";

const TYPE_LABELS: Record<EntityIndexItem["type"], string> = {
  person: "Person",
  place: "Place",
  organization: "Organization",
  event: "Event",
  topic: "Topic",
  other: "Other",
};

function articleLabel(count: number) {
  return `${count} analyzed article${count === 1 ? "" : "s"}`;
}

export default function TopicCard({ entity }: { entity: EntityIndexItem }) {
  return (
    <article className="group h-full rounded-sm border border-clay-200 bg-clay-50 transition-colors duration-250 hover:bg-clay-100">
      <Link
        href={`/topics/${entity.slug}`}
        className="flex h-full min-h-60 flex-col p-5 sm:p-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-clay-500"
      >
        <div className="flex items-center justify-between gap-4 text-sm text-clay-500">
          <span className="font-semibold uppercase tracking-[0.12em]">
            {TYPE_LABELS[entity.type]}
          </span>
          <span>{articleLabel(entity.articleCount)}</span>
        </div>

        <h2 className="mt-auto pt-12 font-serif text-4xl leading-none underline decoration-transparent underline-offset-4 transition-colors duration-250 group-hover:decoration-brand-500">
          {entity.name}
        </h2>

        <div className="mt-8 flex items-center justify-between border-t border-clay-200 pt-3 text-sm text-clay-500">
          <span>Explore coverage</span>
          <span aria-hidden="true" className="text-lg text-brand-600">
            →
          </span>
        </div>
      </Link>
    </article>
  );
}

export function TopicCardSkeleton() {
  return (
    <article
      aria-hidden="true"
      className="min-h-60 animate-pulse rounded-sm border border-clay-200 p-5 sm:p-6"
    >
      <div className="flex justify-between gap-4">
        <div className="h-4 w-20 rounded-sm bg-clay-200" />
        <div className="h-4 w-28 rounded-sm bg-clay-150" />
      </div>
      <div className="mt-24 h-10 w-3/4 rounded-sm bg-clay-200" />
      <div className="mt-8 border-t border-clay-200 pt-3">
        <div className="h-4 w-32 rounded-sm bg-clay-150" />
      </div>
    </article>
  );
}
