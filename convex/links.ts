import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { isCrawlableResource, normalizeUrl } from "./lib/urls";
import { optionalUser, requireUser } from "./lib/requireUser";
import { rateLimiter } from "./lib/rateLimits";
import { mentionsIn } from "./lib/mentions";

// One field for the search index to cover. Searching only `summary` missed
// every link whose topic lives in its title, its tags, or its domain — which is
// most of the ways people actually look for a link they half-remember.
function searchTextFor(r: {
  url: string; title?: string; summary?: string; siteName?: string; tags?: string[]; note?: string;
}): string {
  let host = "";
  try {
    host = new URL(r.url).hostname.replace(/^www\./, "");
  } catch {
    // Stored URLs are normalized on write, so this should not happen; building
    // search text is never worth throwing over if one ever isn't.
  }
  // The note is in here because people look for a link by what was said about
  // it ("that thing someone posted about rate limiting"), which is often
  // nowhere in the page's own title.
  return [r.title, r.summary, r.note, r.siteName, host, (r.tags ?? []).join(" "), r.url]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .slice(0, 4000);
}

// Reddit's hot score, in its own units: the vote count's order of magnitude
// plus the post's age measured in 45000-second steps, from reddit's epoch. The
// shape is what matters — a link needs ten times the votes to hold its place
// against something half a day newer — so one upvote on a fresh link outranks
// a stale link with a handful, and nothing ever needs re-scoring on a timer.
const HOT_EPOCH_MS = 1_134_028_003_000;
const HOT_WINDOW_MS = 45_000_000;

export function hotRankOf(upvotes: number, createdAt: number): number {
  return Math.log10(Math.max(upvotes, 1)) + (createdAt - HOT_EPOCH_MS) / HOT_WINDOW_MS;
}

function view(r: Doc<"link_resources">) {
  return {
    id: r._id, url: r.url, title: r.title ?? null, summary: r.summary ?? null,
    siteName: r.siteName ?? null, tags: r.tags,
    createdAt: r.createdAt,
    // What the sharer said, and who they are. Denormalized on the row, so a
    // page of 100 links still costs one index read.
    note: r.note ?? null,
    sharedByName: r.sharedByName ?? null,
    channelName: r.channelName ?? null,
    channelSlug: r.channelSlug ?? null,
    // Whether this link was shared in a message we have, i.e. whether asking
    // for its discussion can return anything. Lets the list render the
    // "Comments" affordance without reading the messages table per row.
    hasDiscussion: r.messageId !== undefined,
    // A row the vote backfill hasn't reached reads as zero rather than as a
    // hole the UI has to special-case.
    upvotes: r.upvotes ?? 0,
  };
}

// What someone said when they shared a link: their message with the link
// itself taken out. A markdown link keeps its label — "[the best write-up](…)"
// is commentary, and dropping the whole token would throw it away — and
// Discord's <…> preview-suppressing brackets go with the URL inside them.
export function noteFrom(content: string): string | undefined {
  const text = content
    .replace(/\[([^\]\n]{1,300})\]\(\s*<?https?:\/\/[^\s<>)]+>?\s*\)/g, "$1")
    .replace(/<?https?:\/\/[^\s<>]+>?/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  // A message that was nothing but the URL has no note, not an empty one.
  return text ? text.slice(0, 1000) : undefined;
}

// Record URLs shared in a message as pending resources and schedule enrichment.
export async function enqueueLinks(
  ctx: MutationCtx,
  args: {
    urls: string[]; messageId: Id<"messages">; channelId: Id<"channels">; userId?: Id<"users">; at: number;
    // The message the links came in. Its text, minus the URLs, is what the
    // Resources page shows under the link.
    content?: string; sharedByName?: string;
  },
) {
  let added = 0;
  const note = args.content ? noteFrom(args.content) : undefined;
  // One read per message that carries a link, in a mutation — not a join the
  // Resources query would have to redo on every channel bump.
  const channel = await ctx.db.get(args.channelId);
  for (const raw of args.urls) {
    if (!isCrawlableResource(raw)) continue;
    const url = normalizeUrl(raw);
    if (!url) continue;
    const existing = await ctx.db.query("link_resources").withIndex("by_url", (q) => q.eq("url", url)).unique();
    if (existing) continue;
    await ctx.db.insert("link_resources", {
      url, tags: [], sharedByUserId: args.userId, messageId: args.messageId, channelId: args.channelId,
      note, sharedByName: args.sharedByName, channelName: channel?.name, channelSlug: channel?.slug,
      // Nothing fetches the page, so a new row is never "pending".
      crawlStatus: "done", createdAt: args.at, searchText: searchTextFor({ url, note }),
      upvotes: 0, hotRank: hotRankOf(0, args.at),
    });
    added++;
  }
  return added;
}

export const sortValidator = v.union(v.literal("hot"), v.literal("new"), v.literal("top"));

// `sort` defaults to "new" so the callers that mean "the latest links" — the
// recap pane and its tease — keep reading exactly as they did. The Resources
// page asks for "hot".
export const list = query({
  args: { limit: v.optional(v.number()), sort: v.optional(sortValidator) },
  handler: async (ctx, { limit, sort = "new" }) => {
    const index = sort === "hot" ? "by_hotRank" : sort === "top" ? "by_upvotes" : "by_createdAt";
    const rows = await ctx.db.query("link_resources").withIndex(index).order("desc").take(Math.min(limit ?? 50, 200));
    return rows.map(view);
  },
});

// Which of the links on screen this member has already upvoted. One query for
// the whole page rather than a per-row lookup, and empty (not an error) when
// nobody is signed in, so the list renders the same for a visitor.
export const myUpvotes = query({
  args: {},
  handler: async (ctx) => {
    const user = await optionalUser(ctx);
    if (!user) return [];
    const votes = await ctx.db
      .query("link_votes")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(1000);
    return votes.map((v) => v.resourceId);
  },
});

// Upvote, or take it back. The vote row's existence is the state, so this is
// idempotent per member: clicking twice leaves no vote and no drift in the
// count, and two clients racing resolve under Convex's transaction rather than
// both incrementing.
export const toggleUpvote = mutation({
  args: { resourceId: v.id("link_resources") },
  handler: async (ctx, { resourceId }) => {
    const user = await requireUser(ctx);
    const r = await ctx.db.get(resourceId);
    if (!r) throw new ConvexError({ code: "invalid", message: "That link is no longer here." });
    await rateLimiter.limit(ctx, "voteLink", { key: user._id, throws: true });
    const existing = await ctx.db
      .query("link_votes")
      .withIndex("by_resource_user", (q) => q.eq("resourceId", resourceId).eq("userId", user._id))
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.insert("link_votes", { resourceId, userId: user._id, createdAt: Date.now() });
    }
    // Clamped at zero: a row whose stored count predates the backfill would
    // otherwise be able to go negative on the first un-vote.
    const upvotes = Math.max(0, (r.upvotes ?? 0) + (existing ? -1 : 1));
    await ctx.db.patch(resourceId, { upvotes, hotRank: hotRankOf(upvotes, r.createdAt) });
    return { upvotes, upvoted: !existing };
  },
});

export const byUrl = query({
  args: { url: v.string() },
  handler: async (ctx, { url }) => {
    const n = normalizeUrl(url);
    if (!n) return null;
    const r = await ctx.db.query("link_resources").withIndex("by_url", (q) => q.eq("url", n)).unique();
    return r ? view(r) : null;
  },
});

// Searches every shared link, not just the crawled ones: a link whose crawl is
// pending or failed is still findable by its title or domain, and the UI shows
// its status. This is what the Resources filter box calls.
export const search = query({
  args: { query: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { query: q, limit }) => {
    if (!q.trim()) return [];
    const rows = await ctx.db
      .query("link_resources")
      .withSearchIndex("search_text", (s) => s.search("searchText", q))
      .take(Math.min(limit ?? 20, 50));
    return rows.map(view);
  },
});

// Signed-in users can add a page by hand, with a note saying why it is worth
// reading — that note is the only description the link will have, because
// nothing here fetches the page. Rate-limited because it writes to a list
// everyone reads.
export const requestSummary = mutation({
  args: { url: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, { url: raw, note: rawNote }) => {
    const user = await requireUser(ctx);
    const url = normalizeUrl(raw);
    if (!url) throw new ConvexError({ code: "invalid", message: "That doesn't look like an http(s) URL." });
    // The same rule the Discord ingest applies. Without it, the summarize-link
    // tool was the one way a reaction GIF could still become a "resource".
    if (!isCrawlableResource(url)) {
      throw new ConvexError({
        code: "invalid",
        message: "That's an image, a clip or a GIF — resources are pages worth reading.",
      });
    }
    const note = rawNote?.trim() ? rawNote.trim().slice(0, 1000) : undefined;
    const existing = await ctx.db.query("link_resources").withIndex("by_url", (q) => q.eq("url", url)).unique();
    if (existing) {
      // Someone already shared it. A note from a second person is worth
      // keeping only where there isn't one yet — overwriting the sharer's own
      // words would let anyone rewrite anyone's blurb.
      if (note && !existing.note) {
        await rateLimiter.limit(ctx, "summarizeLink", { key: user._id, throws: true });
        await ctx.db.patch(existing._id, {
          note,
          sharedByName: existing.sharedByName ?? user.displayName ?? user.handle ?? user.name,
          searchText: searchTextFor({ ...existing, note }),
        });
        return { resourceId: existing._id, status: "noted" as const };
      }
      return { resourceId: existing._id, status: "exists" as const };
    }
    await rateLimiter.limit(ctx, "summarizeLink", { key: user._id, throws: true });
    const now = Date.now();
    const resourceId = await ctx.db.insert("link_resources", {
      url, tags: [], sharedByUserId: user._id, crawlStatus: "done", createdAt: now,
      note, sharedByName: user.displayName ?? user.handle ?? user.name,
      searchText: searchTextFor({ url, note }),
      upvotes: 0, hotRank: hotRankOf(0, now),
    });
    return { resourceId, status: "added" as const };
  },
});

// A link's discussion: what was said when it was shared, the replies to that
// message, and anything in the thread hanging off it. Loaded per link, only
// when someone opens it — folding it into links.list would mean reading the
// messages table on every row of the page, and the list would then re-run on
// every message posted anywhere in the community.
export const discussion = query({
  args: { resourceId: v.id("link_resources") },
  handler: async (ctx, { resourceId }) => {
    const r = await ctx.db.get(resourceId);
    if (!r?.messageId) return null;
    const root = await ctx.db.get(r.messageId);
    if (!root || root.hiddenAt) return null;

    const rows: Doc<"messages">[] = await ctx.db
      .query("messages")
      .withIndex("by_replyTo", (q) => q.eq("replyToMessageId", root._id))
      .take(100);
    // A Discord thread started from the message is the same conversation; its
    // messages live in their own channel, which the origin message points at.
    if (root.threadChannelId) {
      const inThread = await ctx.db
        .query("messages")
        .withIndex("by_channel_time", (q) => q.eq("channelId", root.threadChannelId!))
        .order("asc")
        .take(100);
      rows.push(...inThread);
    }

    const seen = new Set<string>([root._id]);
    const comments = [];
    for (const m of rows.sort((a, b) => a.createdAt - b.createdAt)) {
      // A reply posted inside the thread arrives down both paths.
      if (m.hiddenAt || seen.has(m._id)) continue;
      seen.add(m._id);
      comments.push({
        id: m._id,
        author: m.authorDisplay,
        content: m.content,
        createdAt: m.createdAt,
        mentions: await mentionsIn(ctx, m.content),
      });
      if (comments.length >= 50) break;
    }

    const threadChannel = root.threadChannelId ? await ctx.db.get(root.threadChannelId) : null;
    return {
      note: r.note ?? null,
      sharedByName: r.sharedByName ?? root.authorDisplay.name,
      sharedAt: root.createdAt,
      mentions: await mentionsIn(ctx, root.content),
      channelSlug: r.channelSlug ?? null,
      channelName: r.channelName ?? null,
      threadSlug: threadChannel?.slug ?? null,
      comments,
    };
  },
});

// Idempotent backfill for rows written before `searchText` existed; without it
// they are invisible to the new index. Threads a cursor on purpose: these rows
// stay in place, so a repeated `.take()` would re-read the same page forever
// and silently backfill only the first N.
export const backfillSearchText = internalMutation({
  args: { cursor: v.optional(v.string()), updated: v.optional(v.number()) },
  handler: async (ctx, { cursor, updated = 0 }) => {
    const page = await ctx.db.query("link_resources").paginate({ cursor: cursor ?? null, numItems: 200 });
    let n = updated;
    for (const r of page.page) {
      const next = searchTextFor(r);
      if (r.searchText !== next) {
        await ctx.db.patch(r._id, { searchText: next });
        n++;
      }
    }
    if (page.isDone) {
      console.log("links: searchText backfill complete", { updated: n });
      return { updated: n, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.links.backfillSearchText, {
      cursor: page.continueCursor, updated: n,
    });
    return { updated: n, done: false };
  },
});

// Rows written before voting existed have no upvotes and no hotRank. An
// unset indexed field sorts before every number in Convex, which on a
// descending "hot" page puts the entire pre-voting archive underneath the
// newest row — so this is what makes the ranking cover the whole table, not a
// cosmetic tidy-up. Cursored for the same reason as the searchText backfill:
// the rows it fixes stay where they are, so a repeated .take() would re-read
// the first page forever.
export const backfillVoteCounts = internalMutation({
  args: { cursor: v.optional(v.string()), updated: v.optional(v.number()) },
  handler: async (
    ctx,
    { cursor, updated = 0 },
  ): Promise<{ updated: number; done: boolean }> => {
    const page = await ctx.db.query("link_resources").paginate({ cursor: cursor ?? null, numItems: 200 });
    let n = updated;
    for (const r of page.page) {
      if (r.upvotes !== undefined && r.hotRank !== undefined) continue;
      const upvotes = r.upvotes ?? 0;
      await ctx.db.patch(r._id, { upvotes, hotRank: hotRankOf(upvotes, r.createdAt) });
      n++;
    }
    if (page.isDone) {
      console.log("links: vote-count backfill complete", { updated: n });
      return { updated: n, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.links.backfillVoteCounts, {
      cursor: page.continueCursor, updated: n,
    });
    return { updated: n, done: false };
  },
});

// Deletes rows that today's rules would never have stored: reaction GIFs and
// raw attachments, which were only ever filtered at ingest, so anything shared
// before a host joined the list is still sitting in the table. Chains a page at
// a time, and re-reads the rule rather than hardcoding hosts, so running it
// again after the next host is added does the right thing.
export const pruneNonResources = internalMutation({
  args: { at: v.optional(v.string()), removed: v.optional(v.number()), seen: v.optional(v.number()) },
  handler: async (
    ctx,
    { at, removed = 0, seen = 0 },
  ): Promise<{ seen: number; removed: number; done: boolean }> => {
    const page = await ctx.db.query("link_resources").paginate({ cursor: at ?? null, numItems: 200 });
    let gone = removed;
    for (const r of page.page) {
      if (isCrawlableResource(r.url)) continue;
      // Votes are children of the link, not of the table: leaving them behind
      // would keep the voter's arrow lit for a row that no longer exists.
      const votes = await ctx.db
        .query("link_votes")
        .withIndex("by_resource_user", (q) => q.eq("resourceId", r._id))
        .collect();
      for (const vote of votes) await ctx.db.delete(vote._id);
      await ctx.db.delete(r._id);
      gone++;
    }
    const n = seen + page.page.length;
    if (page.isDone) {
      console.log("links: non-resource prune complete", { seen: n, removed: gone });
      return { seen: n, removed: gone, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.links.pruneNonResources, { at: page.continueCursor, removed: gone, seen: n });
    return { seen: n, removed: gone, done: false };
  },
});

// Backfills `note`, `sharedByName` and the channel onto rows written before a
// link carried what was said about it. Reads each row's origin message, which
// is where that text has been sitting all along — so the Resources page shows
// the archive the same way it shows a link shared a minute ago, with no fetch.
// Cursored for the same reason as the other backfills here: the rows it fixes
// stay where they are, so a repeated .take() would re-read the first page
// forever.
export const backfillNotes = internalMutation({
  args: { cursor: v.optional(v.string()), updated: v.optional(v.number()) },
  handler: async (
    ctx,
    { cursor, updated = 0 },
  ): Promise<{ updated: number; done: boolean }> => {
    const page = await ctx.db.query("link_resources").paginate({ cursor: cursor ?? null, numItems: 100 });
    let n = updated;
    for (const r of page.page) {
      if (r.note !== undefined && r.sharedByName !== undefined && r.channelSlug !== undefined) continue;
      if (!r.messageId) continue;
      const m = await ctx.db.get(r.messageId);
      if (!m) continue;
      const channel = r.channelId ? await ctx.db.get(r.channelId) : null;
      const note = r.note ?? noteFrom(m.content);
      const next = {
        note,
        sharedByName: r.sharedByName ?? m.authorDisplay.name,
        channelName: r.channelName ?? channel?.name,
        channelSlug: r.channelSlug ?? channel?.slug,
      };
      await ctx.db.patch(r._id, { ...next, searchText: searchTextFor({ ...r, note }) });
      n++;
    }
    if (page.isDone) {
      console.log("links: note backfill complete", { updated: n });
      return { updated: n, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.links.backfillNotes, { cursor: page.continueCursor, updated: n });
    return { updated: n, done: false };
  },
});
