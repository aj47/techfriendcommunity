import { useState } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";

// Add a link to Resources by hand, with a word about why.
//
// Nothing fetches the page any more, so the note is not optional garnish: it is
// the only description the link will ever have, which is also why it reads
// better than a <meta description> ever did. The list this feeds is a reactive
// query, so the row appears on its own the moment it is written — there is
// nothing to poll and no success state to invent beyond clearing the box.
export default function SummarizeLink({ onAdded }: { onAdded?: () => void }) {
  const { isAuthenticated } = useConvexAuth();
  const requestSummary = useMutation(api.links.requestSummary);
  const [url, setUrl] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  if (!isAuthenticated) return null;

  const submit = async () => {
    const raw = url.trim();
    if (!raw || busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const { status } = await requestSummary({ url: raw, note: why.trim() || undefined });
      setUrl("");
      setWhy("");
      setNote(
        status === "exists"
          ? "Already in Resources."
          : status === "noted"
            ? "Already shared — added your note to it."
            : "Added — it'll appear below.",
      );
      onAdded?.();
    } catch (e) {
      setError(
        e instanceof ConvexError
          ? String((e.data as { message?: string })?.message ?? e.data)
          : "Couldn't add that link. Try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(null);
            setNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
          type="url"
          inputMode="url"
          placeholder="Paste a link to add…"
          aria-label="Paste a link to add to Resources"
          className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-base outline-none focus:border-zinc-600 sm:py-1.5 sm:text-sm"
        />
        <input
          value={why}
          onChange={(e) => {
            setWhy(e.target.value);
            setError(null);
            setNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
          maxLength={1000}
          placeholder="Why it's worth reading (optional)…"
          aria-label="Why this link is worth reading"
          className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-base outline-none focus:border-zinc-600 sm:py-1.5 sm:text-sm"
        />
        <button
          onClick={() => void submit()}
          disabled={!url.trim() || busy}
          className="shrink-0 rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 sm:py-1.5"
        >
          {busy ? "Adding…" : "Add link"}
        </button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : null}
      {note && !error ? <p className="mt-1 text-xs text-emerald-400">{note}</p> : null}
    </div>
  );
}
