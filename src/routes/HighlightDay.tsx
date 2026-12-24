import { Link, useParams } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import SummaryText from "../components/SummaryText";
import { prettyDate } from "../lib/format";
import { pageTitle, usePageMeta } from "../lib/head";

export default function HighlightDay() {
  const { date = "" } = useParams();
  const day = useQuery(api.summaries.forDate, { date });
  usePageMeta(pageTitle(`Highlights for ${prettyDate(date, true)}`));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <Link to="/highlights" className="text-sm text-emerald-400 hover:underline">
          ← All highlights
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">{prettyDate(date, true)}</h1>
        {day ? (
          <p className="mt-1 text-sm tabular-nums text-zinc-500">
            {day.entries[0].messageCount.toLocaleString()} messages · {day.entries[0].activeUsers} people
          </p>
        ) : null}
      </header>
      {day === undefined ? (
        <p className="text-zinc-500">Loading…</p>
      ) : day === null ? (
        <p className="text-zinc-500">There is no digest for this day.</p>
      ) : (
        <>
          {day.entries.map((e) => (
            <section
              key={e.channelSlug ?? e.channelName}
              className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-5 sm:px-6"
            >
              {day.entries.length > 1 ? <h2 className="mb-3 font-semibold">#{e.channelName}</h2> : null}
              <SummaryText text={e.summaryText} />
            </section>
          ))}
          <nav aria-label="Other days" className="grid grid-cols-2 gap-3 text-sm text-zinc-200">
            {day.older ? (
              <Link to={`/highlights/${day.older}`} className="rounded-lg border border-zinc-800 px-4 py-3 hover:bg-zinc-900">
                ← {prettyDate(day.older)}
              </Link>
            ) : (
              <span />
            )}
            {day.newer ? (
              <Link to={`/highlights/${day.newer}`} className="rounded-lg border border-zinc-800 px-4 py-3 text-right hover:bg-zinc-900">
                {prettyDate(day.newer)} →
              </Link>
            ) : null}
          </nav>
        </>
      )}
    </div>
  );
}
