import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { timeAgo } from "../lib/format";
import { linkify } from "../lib/linkify";

// What the community said about a link, under the link.
//
// A shared link's real description is the message it arrived in and the replies
// it drew — not the page's own <meta description>, which is marketing, and not
// a crawl, which this app no longer does. The note itself rides on the link row
// (links.list returns it), so this component is only the conversation: the
// replies to that message plus any Discord thread hanging off it.
//
// It queries lazily — "skip" until someone opens it — because folding comments
// into the list would mean reading the messages table once per row, and would
// make the whole Resources page re-run on every message posted anywhere.
export default function LinkDiscussion({ resourceId }: { resourceId: Id<"link_resources"> }) {
  const [open, setOpen] = useState(false);
  const data = useQuery(api.links.discussion, open ? { resourceId } : "skip");

  return (
    <div className="mt-1.5">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="text-xs text-zinc-400 hover:text-emerald-400"
      >
        {open ? "Hide discussion" : "Discussion"}
        {data ? ` (${data.comments.length}${data.comments.length === 50 ? "+" : ""})` : ""}
      </button>

      {open ? (
        data === undefined ? (
          <p className="mt-1 text-xs text-zinc-500">Loading…</p>
        ) : data === null ? (
          <p className="mt-1 text-xs text-zinc-500">This link wasn't shared in a message we have.</p>
        ) : (
          <div className="mt-2 space-y-2 border-l border-zinc-800 pl-3">
            {data.comments.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No replies yet
                {data.channelSlug ? (
                  <>
                    {" — "}
                    <Link to={`/channels/${data.channelSlug}`} className="text-emerald-400 hover:underline">
                      say something in #{data.channelName ?? data.channelSlug}
                    </Link>
                  </>
                ) : null}
                .
              </p>
            ) : (
              data.comments.map((c) => (
                <div key={c.id} className="min-w-0">
                  <p className="text-xs text-zinc-500">
                    <span className="font-medium text-zinc-300">{c.author.name}</span> · {timeAgo(c.createdAt)}
                  </p>
                  {/* linkify, never dangerouslySetInnerHTML: this is Discord
                      text, so mentions and URLs are resolved into elements. */}
                  <p className="whitespace-pre-wrap break-words text-sm text-zinc-300">
                    {linkify(c.content, c.id, c.mentions)}
                  </p>
                </div>
              ))
            )}
            {data.threadSlug ? (
              <Link to={`/channels/${data.threadSlug}`} className="block text-xs text-emerald-400 hover:underline">
                Open the thread →
              </Link>
            ) : data.channelSlug && data.comments.length ? (
              <Link to={`/channels/${data.channelSlug}`} className="block text-xs text-emerald-400 hover:underline">
                Open #{data.channelName ?? data.channelSlug} →
              </Link>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
