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
    <div className="space-y-4">
      <Link to="/highlights" className="text-sm text-emerald-400 hover:underline">
        ← All highlights
      </Link>
      <h1 className="text-lg font-semibold">{prettyDate(date, true)}</h1>
      {day === undefined ? (
        <p className="text-zinc-500">Loading…</p>
      ) : day === null ? (
        <p className="text-zinc-500">There is no digest for this day.</p>
      ) : (
        <>
          {day.entries.map((e) => (
            <section
              key={e.channelSlug ?? e.channelName}
              className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-4 sm:px-5"
            >
              {day.entries.length > 1 ? <h2 className="mb-3 font-semibold">#{e.channelName}</h2> : null}
              <SummaryText text={e.summaryText} />
              <p className="mt-4 text-xs text-zinc-500">
                {e.messageCount.toLocaleString()} messages · {e.activeUsers} people
              </p>
            </section>
          ))}
          <nav className="flex justify-between gap-3 text-sm text-emerald-400">
            {day.older ? (
              <Link to={`/highlights/${day.older}`} className="hover:underline">
                ← {prettyDate(day.older)}
              </Link>
            ) : (
              <span />
            )}
            {day.newer ? (
              <Link to={`/highlights/${day.newer}`} className="hover:underline">
                {prettyDate(day.newer)} →
              </Link>
            ) : null}
          </nav>
        </>
      )}
    </div>
  );
}
