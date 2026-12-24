// Discord writes a mention as the raw snowflake — "<@123…>", "<#123…>" — and
// that is what the mirror stores. Names are resolved server-side because only
// the server can index into users and channels, and on read rather than at
// ingest because a display name changes after a message is written.
//
// Anyone who has posted in a mirrored channel has a row (ingest creates shadow
// users), so most mentions resolve; the rest are drawn as a neutral chip. The
// id comes back as a map key, but the caller already has it — it is sitting in
// the message text it just received — so this exposes nothing new.
//
// Lives here, not in messages.ts, because the Resources page resolves mentions
// in a link's note and its comments too, and messages.ts already imports from
// links.ts.

// Both query and mutation contexts reach this; all it needs is a db it can
// read through.
type QueryLike = { db: any };

const MENTION_RE = /<@!?(\d+)>|<#(\d+)>/g;

export async function mentionsIn(ctx: QueryLike, content: string): Promise<Record<string, string>> {
  const users = new Set<string>();
  const channels = new Set<string>();
  for (const m of content.matchAll(MENTION_RE)) {
    if (m[1]) users.add(m[1]);
    else if (m[2]) channels.add(m[2]);
  }
  const out: Record<string, string> = {};
  for (const id of users) {
    const u = await ctx.db
      .query("users")
      .withIndex("by_discordUserId", (q: any) => q.eq("discordUserId", id))
      .unique();
    const name = u?.displayName ?? u?.handle ?? u?.name;
    if (name) out[id] = name;
  }
  // Snowflakes are unique across kinds, so users and channels share one map.
  for (const id of channels) {
    const c = await ctx.db
      .query("channels")
      .withIndex("by_discordChannelId", (q: any) => q.eq("discordChannelId", id))
      .unique();
    if (c) out[id] = c.name;
  }
  return out;
}
