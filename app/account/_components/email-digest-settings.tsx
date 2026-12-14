"use client";

import { useEffect, useState } from "react";
import Button from "@/app/_components/ui/button/button";

type DigestFrequency = "daily" | "every_three_days" | "weekly";
type DigestEntity = { id: string; name: string; slug: string; type: string };

const frequencies: { value: DigestFrequency; label: string }[] = [
  { value: "daily", label: "Every day · articles from the last 3 days" },
  {
    value: "every_three_days",
    label: "Every three days · articles from the last 7 days",
  },
  { value: "weekly", label: "Once a week · articles from the last 14 days" },
];

export default function EmailDigestSettings({
  initialFrequency,
  initialEntities,
}: {
  initialFrequency: DigestFrequency;
  initialEntities: DigestEntity[];
}) {
  const [frequency, setFrequency] = useState(initialFrequency);
  const [selected, setSelected] = useState(initialEntities);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DigestEntity[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const term = query.trim();
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      if (term.length < 2) {
        setResults([]);
        setIsSearching(false);
        return;
      }
      setIsSearching(true);
      try {
        const response = await fetch(
          `/api/v1/entities?q=${encodeURIComponent(term)}&pageSize=8&sort=articleCount`,
          { signal: controller.signal },
        );
        const body = await response.json();
        if (!response.ok || !body.data) throw new Error("Search is unavailable right now.");
        setResults(body.data.entities as DigestEntity[]);
      } catch (searchError) {
        if (!controller.signal.aborted) {
          setError(searchError instanceof Error ? searchError.message : "Search failed.");
        }
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, term.length < 2 ? 0 : 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query]);

  function addEntity(entity: DigestEntity) {
    if (selected.some((item) => item.id === entity.id)) return;
    setSelected((items) => [...items, entity]);
    setQuery("");
    setResults([]);
    setError("");
    setMessage("");
  }

  async function save() {
    setIsSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/v1/account/email-digest", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          frequency,
          entityIds: selected.map((entity) => entity.id),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Unable to save your alert settings.");
      setMessage("Your email alert settings have been saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save your alert settings.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="flex w-full flex-col gap-5" aria-labelledby="email-digest-heading">
      <div>
        <h2 id="email-digest-heading" className="mb-2 text-center font-serif text-2xl">
          Topic email alerts
        </h2>
        <p className="text-sm text-clay-600">
          Get a digest when new matching articles are analyzed. Alerts reflect activity in Unearth&apos;s collection, not all coverage of a topic.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="digest-entity-search" className="text-lg">
          Topics and entities
        </label>
        <div className="rounded-md border border-clay-200 bg-clay-150 p-1.5 transition-colors duration-250 focus-within:border-clay-800">
          <input
            id="digest-entity-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search people, places, organizations, and topics..."
            autoComplete="off"
            className="h-11 w-full bg-transparent px-3 placeholder:text-clay-400 focus:outline-none"
          />
        </div>
        {isSearching && <p className="text-sm text-clay-500">Searching entities…</p>}
        {query.trim().length >= 2 && !isSearching && results.length > 0 && (
          <ul className="overflow-hidden rounded-md border border-clay-200 bg-clay-50" aria-label="Entity search results">
            {results
              .filter((entity) => !selected.some((item) => item.id === entity.id))
              .map((entity) => (
                <li key={entity.id}>
                  <button
                    type="button"
                    onClick={() => addEntity(entity)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-clay-100 focus-visible:outline-2 focus-visible:outline-clay-800"
                  >
                    <span>{entity.name}</span>
                    <span className="text-xs capitalize text-clay-500">{entity.type}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
        {query.trim().length >= 2 && !isSearching && results.length === 0 && (
          <p className="text-sm text-clay-500">No matching entities found.</p>
        )}
        {selected.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Followed entities">
            {selected.map((entity) => (
              <li key={entity.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected((items) => items.filter((item) => item.id !== entity.id));
                    setMessage("");
                  }}
                  aria-label={`Unfollow ${entity.name}`}
                  className="rounded bg-clay-900 px-3 py-1 text-sm text-clay-50 hover:bg-clay-700"
                >
                  {entity.name} <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-lg">I&apos;d like to receive email alerts</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {frequencies.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="digest-frequency"
                value={option.value}
                checked={frequency === option.value}
                onChange={() => {
                  setFrequency(option.value);
                  setMessage("");
                }}
                className="accent-clay-800"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      <Button type="button" onClick={save} disabled={isSaving} className="w-full">
        {isSaving ? "Saving…" : "Save email alerts"}
      </Button>
    </section>
  );
}
