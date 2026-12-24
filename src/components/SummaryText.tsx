import { linkify } from "../lib/linkify";

// The bot writes summaries as light Discord markdown (**bold**, `code`, "- "
// bullets, "## " headings, <t:...> timestamps). Rendering it as React elements
// rather than HTML keeps the text unescaped-by-construction — nothing here can
// inject markup. URLs and timestamps become real elements via linkify(), same
// guarantee.

// `code` spans and links, the two things that can appear inside a bold run —
// the bot writes usernames as **`name`**, which used to reach the page with its
// backticks intact.
function codeAndLinks(text: string, key: string) {
  return text.split(/(`[^`\n]+`)/g).map((part, i) =>
    part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
      <code key={`${key}-c${i}`} className="rounded bg-zinc-800/80 px-1 py-px text-[13px] text-zinc-200">
        {part.slice(1, -1)}
      </code>
    ) : (
      <span key={`${key}-t${i}`}>{linkify(part, `${key}-t${i}`)}</span>
    ),
  );
}

function inline(line: string, key: string) {
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={`${key}-b${i}`} className="font-semibold text-zinc-100">
        {codeAndLinks(part.slice(2, -2), `${key}-b${i}`)}
      </strong>
    ) : (
      <span key={`${key}-s${i}`}>{codeAndLinks(part, `${key}-s${i}`)}</span>
    ),
  );
}

export default function SummaryText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-[15px] leading-relaxed text-zinc-300">
      {text.split("\n").map((raw, i) => {
        const line = raw.trimEnd();
        const key = `l${i}`;
        if (!line.trim()) return <div key={key} className="h-1.5" />;
        const heading = line.match(/^#{1,4}\s+(.*)$/);
        if (heading) {
          return (
            <h4 key={key} className="pt-1 text-sm font-semibold uppercase tracking-wide text-zinc-400">
              {inline(heading[1], key)}
            </h4>
          );
        }
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        if (bullet) {
          return (
            <div key={key} className="flex gap-2">
              <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-600" />
              <p className="min-w-0 break-words">{inline(bullet[1], key)}</p>
            </div>
          );
        }
        return (
          <p key={key} className="break-words">
            {inline(line, key)}
          </p>
        );
      })}
    </div>
  );
}
