import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export const roleValidator = v.union(
  v.literal("member"),
  v.literal("mod"),
  v.literal("banned"),
);

export const messageSourceValidator = v.union(
  v.literal("discord"),
  v.literal("web"),
  v.literal("email"),
);

export default defineSchema({
  ...authTables,

  // Extends Convex Auth's users table (auth fields first, app fields after).
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),

    handle: v.optional(v.string()),
    displayName: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    // Discord snowflake of a linked account. Internal only — never returned by a public query.
    discordUserId: v.optional(v.string()),
    // Backfilled/mirrored author with no claimed account yet.
    isShadow: v.optional(v.boolean()),
    role: v.optional(roleValidator),
  })
    .index("email", ["email"])
    .index("by_handle", ["handle"])
    .index("by_discordUserId", ["discordUserId"]),

  channels: defineTable({
    discordChannelId: v.string(),
    slug: v.string(),
    name: v.string(),
    topic: v.optional(v.string()),
    position: v.number(),
    lastMessageAt: v.optional(v.number()),
    messageCount: v.number(),
    // Threads are modeled as channels with a parent, reusing the same
    // messages/webhook/posting infrastructure instead of a parallel concept.
    isThread: v.optional(v.boolean()),
    parentChannelId: v.optional(v.id("channels")),
  })
    .index("by_slug", ["slug"])
    .index("by_discordChannelId", ["discordChannelId"])
    .index("by_parentChannelId", ["parentChannelId"]),

  // Discord webhook URLs are capability secrets. Internal only.
  channelSecrets: defineTable({
    channelId: v.id("channels"),
    webhookUrl: v.string(),
  }).index("by_channelId", ["channelId"]),

  messages: defineTable({
    channelId: v.id("channels"),
    authorUserId: v.optional(v.id("users")),
    // Denormalized so Discord-only and shadow authors render without a join.
    authorDisplay: v.object({
      name: v.string(),
      avatarUrl: v.optional(v.string()),
    }),
    content: v.string(),
    source: messageSourceValidator,
    discordMessageId: v.optional(v.string()),
    replyToDiscordMessageId: v.optional(v.string()),
    urls: v.array(v.string()),
    status: v.union(
      v.literal("synced"),
      v.literal("pending"),
      v.literal("failed"),
    ),
    // Legacy. Set on every message written while the site exposed WebMCP tools,
    // where an agent could stage a draft for a human to send. The tools are gone;
    // the column stays optional until the rows carrying it age out of retention,
    // because Convex validates existing documents against the schema on deploy.
    agentAssisted: v.optional(v.boolean()),
    // Resolved pointer for a reply, web- or Discord-originated (Discord's raw
    // id lives in replyToDiscordMessageId; this is set whenever the target
    // is a message we actually have). Discord threads created from a message
    // share that message's id, so a thread's presence is found by looking up
    // channels.by_discordChannelId with this message's own discordMessageId —
    // no separate link is needed, but the resolved channel is denormalized
    // here once found so channel views don't pay an extra read per message.
    replyToMessageId: v.optional(v.id("messages")),
    threadChannelId: v.optional(v.id("channels")),
    createdAt: v.number(),
    editedAt: v.optional(v.number()),
    hiddenAt: v.optional(v.number()),
  })
    .index("by_channel_time", ["channelId", "createdAt"])
    // Community-wide "latest messages" on the home page. Without it that view
    // would have to fan out over every channel on every new message.
    .index("by_createdAt", ["createdAt"])
    .index("by_author", ["authorUserId", "createdAt"])
    .index("by_discordMessageId", ["discordMessageId"])
    // Every reply to one message, which is how a shared link finds the
    // comments it drew: the Resources page reads a link's discussion as the
    // replies to the message that shared it, plus that message's thread.
    .index("by_replyTo", ["replyToMessageId", "createdAt"])
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["channelId"],
    }),

  // Anonymous field performance samples. No URL query, account ID, IP, or UA
  // is stored; only coarse route/device/auth groups are needed for p75 trends.
  vital_samples: defineTable({
    name: v.union(v.literal("LCP"), v.literal("INP"), v.literal("CLS")),
    value: v.number(),
    page: v.string(),
    device: v.union(v.literal("mobile"), v.literal("tablet"), v.literal("desktop")),
    cohort: v.union(v.literal("visitor"), v.literal("member")),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),

  // Read-only mirror of the Discord bot's user_points table, pushed by the
  // bridge. The bot's LLM-judged points are the community's only scoring
  // system; nothing here computes or awards points.
  leaderboard_mirror: defineTable({
    discordUserId: v.string(),
    name: v.string(),
    points: v.number(),
    // Everything this member has ever been awarded. `points` is a spendable
    // balance in the bot — colours, GIF bypasses and frenbot access all take
    // from it — so it stops answering "how much have they contributed" the
    // moment they spend any. Optional because a bot older than the column
    // pushes rows without it.
    lifetimePoints: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_discordUserId", ["discordUserId"])
    .index("by_points", ["points"])
    // The mirror's freshness is "when did the bot last push", i.e. the newest
    // updatedAt — not the updatedAt of whichever row happens to be oldest.
    .index("by_updatedAt", ["updatedAt"]),

  // The Discord bot's daily per-channel summaries, pushed by the bridge.
  // The bot posts the summary body into a Discord *thread*, and threads are not
  // mirrored, so this table is the web app's only copy of that text.
  channel_summaries: defineTable({
    channelId: v.id("channels"),
    channelName: v.string(),
    // The day summarized, YYYY-MM-DD in the bot's local timezone.
    date: v.string(),
    summaryText: v.string(),
    messageCount: v.number(),
    activeUsers: v.number(),
    createdAt: v.number(),
  })
    .index("by_channel_date", ["channelId", "date"])
    .index("by_date", ["date"]),

  // Idempotency for inbound AgentMail replies. Previously piggybacked on the
  // points ledger; it is bookkeeping, not scoring, so it gets its own table.
  processed_emails: defineTable({
    dedupeKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_dedupeKey", ["dedupeKey"])
    .index("by_createdAt", ["createdAt"]),

  link_resources: defineTable({
    url: v.string(),
    title: v.optional(v.string()),
    summary: v.optional(v.string()),
    siteName: v.optional(v.string()),
    // og:image, for the preview cards on the landing page. Optional forever:
    // plenty of pages have none, and rows written before this existed keep
    // rendering as a plain card.
    imageUrl: v.optional(v.string()),
    // When the og:image fetch last ran, image or no image. Without it the
    // backfill would re-fetch every page that simply hasn't got one.
    imageAttemptedAt: v.optional(v.number()),
    tags: v.array(v.string()),
    // What the person who shared it said about it: their Discord message with
    // the URL itself taken out. This is the blurb the Resources page leads
    // with — a member's own "this is the best write-up on X I've read" beats a
    // page's marketing <meta description>, and it costs no fetch. Optional
    // because a link can be shared with no words at all (and because rows
    // written before this existed keep rendering without one).
    note: v.optional(v.string()),
    // Who shared it and where, denormalized at insert. A join per row would
    // make the list re-run on every message (channels.lastMessageAt is patched
    // on each one), so these are copies on purpose.
    sharedByName: v.optional(v.string()),
    channelName: v.optional(v.string()),
    channelSlug: v.optional(v.string()),
    // title + summary + siteName + tags + url, lowercased, maintained on write.
    // The search index needs one field, and searching only `summary` missed
    // every link whose topic appears in its title, tags, or domain.
    searchText: v.optional(v.string()),
    sharedByUserId: v.optional(v.id("users")),
    messageId: v.optional(v.id("messages")),
    channelId: v.optional(v.id("channels")),
    // Legacy. Nothing fetches a shared page any more — a link's description is
    // what the community wrote about it (see `note`), not what the page says
    // about itself — so every new row is inserted "done". The column stays
    // because existing rows carry it and Convex validates them on deploy.
    crawlStatus: v.union(
      v.literal("pending"),
      v.literal("done"),
      v.literal("failed"),
    ),
    failReason: v.optional(v.string()),
    createdAt: v.number(),
    // Denormalized vote count. The votes themselves are rows in link_votes;
    // this is what the list sorts and renders, so a page of 100 links costs one
    // index read instead of 100 counting scans. Optional because rows written
    // before voting existed must still validate — links.backfillVoteCounts
    // stamps 0 on them, and every new row is inserted with it set.
    upvotes: v.optional(v.number()),
    // Reddit's hot score: log10(max(upvotes, 1)) plus age in 45000-second
    // units. A function of upvotes and createdAt only, so it can be stored and
    // indexed — recomputed on each vote, never on read. Ranking by it in a
    // query instead would mean reading the whole table on every page load.
    hotRank: v.optional(v.number()),
  })
    .index("by_url", ["url"])
    .index("by_createdAt", ["createdAt"])
    .index("by_upvotes", ["upvotes"])
    .index("by_hotRank", ["hotRank"])
    .index("by_messageId", ["messageId"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["crawlStatus"],
    }),

  // One row per (link, member): its existence *is* the upvote, so a double
  // click can't count twice and un-voting is a delete. by_resource_user is the
  // uniqueness check on write; by_user is how the client learns which of the
  // links on screen it has already voted for, in one query rather than one per
  // row.
  link_votes: defineTable({
    resourceId: v.id("link_resources"),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_resource_user", ["resourceId", "userId"])
    .index("by_user", ["userId"]),

  digest_subscriptions: defineTable({
    userId: v.id("users"),
    channelId: v.id("channels"),
    cadence: v.union(v.literal("daily"), v.literal("weekly")),
    lastSentAt: v.optional(v.number()),
    // Authenticates a reply to this subscription's digests; see lib/replyToken.
    // Optional only so rows written before it existed still validate —
    // sendDigests mints one before the subject line can ever carry it.
    replyToken: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_channel_cadence", ["channelId", "cadence"])
    .index("by_replyToken", ["replyToken"]),

  // Maps an AgentMail thread back to (user, channel): one thread per pair, forever.
  digest_threads: defineTable({
    userId: v.id("users"),
    channelId: v.id("channels"),
    agentmailThreadId: v.string(),
    lastDigestAt: v.optional(v.number()),
  })
    .index("by_thread", ["agentmailThreadId"])
    .index("by_user_channel", ["userId", "channelId"]),

  // Short-lived codes for claiming a Discord identity via `!link CODE`.
  link_codes: defineTable({
    code: v.string(),
    userId: v.id("users"),
    expiresAt: v.number(),
  }).index("by_code", ["code"]),

  moderation_log: defineTable({
    actorUserId: v.id("users"),
    action: v.string(),
    targetId: v.string(),
    reason: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_time", ["createdAt"]),
});
