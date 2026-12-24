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

// The bot writes a story on one line:
//   **Headline** - what happened - **`who`** <t:…:t> [source](<…>)
// Split here so the headline can lead and the credit can sit quietly below.
// Anything that doesn't fit the shape returns null and renders as it always has.
const CREDIT =
  /\s*(?:[-–—]\s*)?((?:\*\*`[^`]+`\*\*[\s/,&+]*)*(?:<t:\d+(?::\w)?>\s*)?(?:\[source\]\(<?https?:\/\/[^\s<>)]+>?\)\s*)*)$/i;

function storyOf(bullet: string) {
  const lead = bullet.match(/^(\*\*.+?\*\*|\[[^\]]+\]\(<?https?:\/\/[^\s<>)]+>?\))\s*(?:[-–—:]\s*)?(.*)$/);
  if (!lead) return null;
  const credit = lead[2].match(CREDIT)?.[1].trim() ?? "";
  const cut = credit ? lead[2].slice(0, lead[2].length - (lead[2].match(CREDIT)?.[0].length ?? 0)) : lead[2];
  return { title: lead[1], detail: cut.trim(), credit: credit.replace(/`/g, "").replace(/\*\*/g, "") };
}

export default function SummaryText({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-zinc-300">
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
        // "**🔥 Highlights**" alone on a line is the bot's section heading.
        const section = line.match(/^\*\*([^*]+)\*\*$/);
        if (section) {
          return (
            <h3 key={key} className="border-b border-zinc-800 pb-2 pt-3 text-base font-semibold text-zinc-100 first:pt-0">
              {section[1].trim()}
            </h3>
          );
        }
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        const story = bullet ? storyOf(bullet[1]) : null;
        if (story) {
          return (
            <div key={key} className="py-1.5">
              <p className="break-words font-semibold text-zinc-100">{inline(story.title, `${key}-h`)}</p>
              {story.detail ? <p className="break-words text-zinc-300">{inline(story.detail, `${key}-d`)}</p> : null}
              {story.credit ? (
                <p className="mt-0.5 break-words text-xs text-zinc-500">{linkify(story.credit, `${key}-c`)}</p>
              ) : null}
            </div>
          );
        }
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
