import { Link } from "react-router-dom";
import { usePaginatedQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { prettyDate } from "../lib/format";
import { pageTitle, usePageMeta } from "../lib/head";

const PAGE = 30;

type Day = {
  id: string;
  date: string;
  channelName: string;
  messageCount: number;
  activeUsers: number;
  topics: string[];
};

// "2026-12-23" → its parts, read as a calendar day in the reader's own zone.
function partsOf(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const at = new Date(y, m - 1, d);
  return {
    day: d,
    weekday: at.toLocaleDateString(undefined, { weekday: "short" }),
    month: at.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
  };
}

function byMonth(days: Day[]) {
  const months: { month: string; days: Day[] }[] = [];
  for (const day of days) {
    const { month } = partsOf(day.date);
    if (months.at(-1)?.month !== month) months.push({ month, days: [] });
    months.at(-1)!.days.push(day);
  }
  return months;
}

function Counts({ day }: { day: Day }) {
  return (
    <span className="text-xs tabular-nums text-zinc-500">
      {day.messageCount.toLocaleString()} messages · {day.activeUsers} people
      {day.channelName !== "general" ? ` · #${day.channelName}` : ""}
    </span>
  );
}

function Latest({ day }: { day: Day }) {
  return (
    <Link
      to={`/highlights/${day.date}`}
      className="group block rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-zinc-900/60 to-zinc-900/40 p-5 hover:border-emerald-500/60 sm:p-6"
    >
      <p className="text-xs font-medium text-emerald-400">Latest digest</p>
      <h2 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{prettyDate(day.date)}</h2>
      {day.topics.length ? (
        <ul className="mt-4 space-y-2">
          {day.topics.map((topic, i) => (
            <li key={i} className="flex gap-3 text-[15px] text-zinc-200">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span className="min-w-0 break-words">{topic}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Counts day={day} />
        <span className="text-sm font-medium text-emerald-400 group-hover:underline">Read the full digest →</span>
      </div>
    </Link>
  );
}

function Row({ day }: { day: Day }) {
  const { day: number, weekday } = partsOf(day.date);
  return (
    <li>
      <Link to={`/highlights/${day.date}`} className="flex gap-4 rounded-lg px-2 py-3 hover:bg-zinc-900 sm:px-3">
        <span className="w-10 shrink-0 text-center">
          <span className="block text-xl font-semibold leading-6 tabular-nums text-zinc-100">{number}</span>
          <span className="block text-xs text-zinc-500">{weekday}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[15px] leading-snug text-zinc-200">
            {day.topics.length ? day.topics.slice(0, 4).join(" · ") : `Digest for ${prettyDate(day.date)}`}
          </span>
          <span className="mt-1 block">
            <Counts day={day} />
          </span>
        </span>
      </Link>
    </li>
  );
}

// The archive of daily digests: the newest one up front, then a timeline by
// month. Each day opens on its own page so it can be linked to.
export default function Highlights() {
  const { results, status, loadMore } = usePaginatedQuery(api.summaries.history, {}, { initialNumItems: PAGE });
  usePageMeta(pageTitle("Highlights"), "Every daily digest of the techfren community.");
  const [latest, ...rest] = results as Day[];

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Highlights</h1>
        <p className="mt-1 text-sm text-zinc-400">What the community built, found and argued about, one day at a time.</p>
      </header>
      {status === "LoadingFirstPage" ? (
        <p className="text-zinc-500">Loading…</p>
      ) : !latest ? (
        <p className="text-zinc-500">No digests yet.</p>
      ) : (
        <>
          <Latest day={latest} />
          {byMonth(rest).map(({ month, days }) => (
            <section key={month}>
              <h2 className="border-b border-zinc-800 px-2 pb-2 text-sm font-semibold text-zinc-400 sm:px-3">{month}</h2>
              <ol className="mt-1">
                {days.map((day) => (
                  <Row key={day.id} day={day} />
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <button
          onClick={() => loadMore(PAGE)}
          disabled={status === "LoadingMore"}
          className="w-full rounded-md border border-zinc-800 px-3 py-2.5 text-sm text-zinc-300 hover:bg-zinc-900 disabled:opacity-50"
        >
          {status === "LoadingMore" ? "Loading…" : "Show older days"}
        </button>
      ) : null}
    </div>
  );
}
