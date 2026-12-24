import { Link } from "react-router-dom";
import { usePaginatedQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { prettyDate } from "../lib/format";
import { pageTitle, usePageMeta } from "../lib/head";

const PAGE = 30;

// The archive of daily digests: a scannable list of days, each opening in full
// on its own page so it can be linked to.
export default function Highlights() {
  const { results, status, loadMore } = usePaginatedQuery(api.summaries.history, {}, { initialNumItems: PAGE });
  usePageMeta(pageTitle("Highlights"), "Every daily digest of the techfren community.");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Highlights</h1>
        <p className="text-sm text-zinc-500">Every daily digest the techfren bot has written, newest first.</p>
      </div>
      {status === "LoadingFirstPage" ? (
        <p className="text-zinc-500">Loading…</p>
      ) : results.length === 0 ? (
        <p className="text-zinc-500">No digests yet.</p>
      ) : (
        <ol className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
          {results.map((r) => (
            <li key={r.id}>
              <Link to={`/highlights/${r.date}`} className="block px-4 py-3 hover:bg-zinc-900">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">
                    {prettyDate(r.date, true)}
                    {r.channelName !== "general" ? (
                      <span className="font-normal text-zinc-500"> · #{r.channelName}</span>
                    ) : null}
                  </span>
                  <span className="text-xs tabular-nums text-zinc-500">
                    {r.messageCount.toLocaleString()} messages · {r.activeUsers} people
                  </span>
                </span>
                {r.topics.length ? (
                  <span className="mt-1 line-clamp-2 break-words text-sm text-zinc-400">
                    {r.topics.join(" · ")}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ol>
      )}
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <button
          onClick={() => loadMore(PAGE)}
          disabled={status === "LoadingMore"}
          className="w-full rounded-md border border-zinc-800 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-900 disabled:opacity-50"
        >
          {status === "LoadingMore" ? "Loading…" : "Show older days"}
        </button>
      ) : null}
    </div>
  );
}
