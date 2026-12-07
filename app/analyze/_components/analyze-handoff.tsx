"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AnalysisLimitModal from "@/app/_components/ui/modal/analysis-limit-modal";
import Button from "@/app/_components/ui/button/button";
import useArticle from "@/app/_hooks/use-article";

type QueueJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  message: string | null;
  resultSlug: string | null;
};

export default function AnalyzeHandoff({
  articleUrl,
  title,
}: {
  articleUrl: string;
  title: string;
}) {
  const router = useRouter();
  const { analyzeArticle, isAnalyzing, limit, clearLimit } = useArticle();
  const [jobId, setJobId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function startAnalysis() {
    setMessage("");
    const result = await analyzeArticle(articleUrl);
    if (result.kind === "success") {
      setJobId(result.jobId);
      setMessage("Your article is in the analysis queue.");
      return;
    }
    setMessage(result.message);
  }

  useEffect(() => {
    if (!jobId) return;
    let active = true;

    async function pollQueue() {
      try {
        const response = await fetch("/api/v1/analysis-queue", {
          cache: "no-store",
        });
        const payload = await response.json();
        if (!active || !response.ok || !Array.isArray(payload.data)) return;

        const job = (payload.data as QueueJob[]).find(
          (candidate) => candidate.id === jobId,
        );
        if (job?.status === "completed" && job.resultSlug) {
          router.replace(`/article/${encodeURIComponent(job.resultSlug)}`);
        } else if (job?.status === "failed") {
          setMessage(job.message ?? "Unable to analyze this article.");
          setJobId(null);
        } else if (job?.status === "running") {
          setMessage(job.message ?? "Analyzing your article…");
        }
      } catch {
        // Keep polling through temporary network errors.
      }
    }

    void pollQueue();
    const interval = window.setInterval(() => void pollQueue(), 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [jobId, router]);

  return (
    <>
      <main className="mx-auto flex min-h-[60vh] w-full max-w-3xl flex-col justify-center gap-6 px-5 py-16 sm:px-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-clay-500">
          Unearth article analysis
        </p>
        <h1 className="font-serif text-4xl leading-tight sm:text-5xl">
          {title}
        </h1>
        <p className="break-all text-sm text-clay-500">{articleUrl}</p>
        <p>
          This article hasn’t been analyzed on Unearth yet. Start an analysis to
          see its summary, reporting, and claims.
        </p>
        {message && (
          <p role="status" className={jobId ? "text-clay-600" : "text-red-700"}>
            {message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <Button
            type="button"
            onClick={() => void startAnalysis()}
            disabled={isAnalyzing || Boolean(jobId)}
          >
            {isAnalyzing
              ? "Adding to queue…"
              : jobId
                ? "Analysis queued"
                : "Analyze this article"}
          </Button>
          <Link
            href={articleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            Read the original article
          </Link>
        </div>
        <Link
          href="/discover"
          className="mt-2 text-sm underline underline-offset-4"
        >
          Back to Discover
        </Link>
      </main>
      <AnalysisLimitModal limit={limit} onCloseAction={clearLimit} />
    </>
  );
}
