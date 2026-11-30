import type { Metadata } from "next";
import GridIcon from "../_components/icons/grid";
import type { EntityIndexSort, EntityType } from "../_lib/types/entities";
import TopicsControls from "./_components/topics-controls";
import TopicsGallery from "./_components/topics-gallery";
import { TopicsProvider } from "./_components/topics-provider";

const ENTITY_TYPES: Array<EntityType | "all"> = [
  "all",
  "person",
  "place",
  "organization",
  "event",
  "topic",
];
const SORTS: EntityIndexSort[] = ["name", "articleCount", "recent"];

export const metadata: Metadata = {
  title: "Unearth News - Topics",
  description:
    "Explore the people, places, organizations, events, and topics represented in Unearth's analyzed collection.",
  alternates: {
    canonical: "/topics",
  },
  openGraph: {
    title: "Unearth News - Topics",
    description:
      "Explore the people, places, organizations, events, and topics represented in Unearth's analyzed collection.",
    url: "https://unearth.news/topics",
  },
  twitter: {
    title: "Unearth News - Topics",
    description:
      "Explore the people, places, organizations, events, and topics represented in Unearth's analyzed collection.",
  },
};

function resolvePage(value: string | string[] | undefined) {
  const page = typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function resolveType(value: string | string[] | undefined): EntityType | "all" {
  return typeof value === "string" && ENTITY_TYPES.includes(value as EntityType)
    ? (value as EntityType)
    : "all";
}

function resolveSort(value: string | string[] | undefined): EntityIndexSort {
  return typeof value === "string" && SORTS.includes(value as EntityIndexSort)
    ? (value as EntityIndexSort)
    : "articleCount";
}

export default async function Topics({ searchParams }: PageProps<"/topics">) {
  const params = await searchParams;
  const initialSearch = typeof params.q === "string" ? params.q : "";
  const initialPage = resolvePage(params.page);
  const initialSort = resolveSort(params.sort);
  const initialType = resolveType(params.type);

  return (
    <TopicsProvider
      initialPage={initialPage}
      initialSearch={initialSearch}
      initialSort={initialSort}
      initialType={initialType}
    >
      <section className="m-4 grid grid-cols-1 items-center gap-8 border-b border-clay-200 pb-8 sm:mx-12 sm:my-6 sm:pb-12 md:my-10 md:grid-cols-[minmax(0,1fr)_auto] md:gap-12 lg:mx-18 xl:mx-24 xl:my-16 xl:pb-22 2xl:mx-auto 2xl:my-22 2xl:max-w-325 2xl:pb-28">
        <div className="flex flex-col gap-6">
          <h1 className="font-serif text-6xl lg:text-7xl">Topics</h1>
          <p className="max-w-150 text-lg">
            Explore the people, places, organizations, events, and themes
            represented in Unearth&apos;s analyzed collection. Topic counts
            reflect the articles Unearth has analyzed, not all coverage of a
            topic.
          </p>
        </div>
        <div className="flex items-center justify-center rounded-sm bg-brand-500 p-10 text-clay-900 sm:p-14">
          <GridIcon className="size-32 sm:size-44" filled />
        </div>
      </section>

      <article className="mx-4 mt-4 flex flex-col gap-12 pt-4 sm:mx-12 sm:mt-6 sm:pt-6 md:mt-10 lg:mx-18 xl:mx-24 xl:mt-16 2xl:mx-auto 2xl:mt-22 2xl:max-w-325">
        <TopicsControls />
        <TopicsGallery />
      </article>
    </TopicsProvider>
  );
}
