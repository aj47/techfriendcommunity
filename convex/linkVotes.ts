import { hotRankOf } from "./links";
import { ensureShadowUser } from "./users";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

// The Discord arrows and the resources page share one vote.
// 🔼 adds this member's upvote. 🔽 removes it. A second press of the same
// arrow changes nothing. The caller skips the bot's own arrow.
export async function applyArrowVote(
  ctx: MutationCtx,
  args: {
    discordMessageId: string;
    discordUserId: string;
    arrow: "up" | "down";
    name?: string;
  },
) {
  const message = await ctx.db
    .query("messages")
    .withIndex("by_discordMessageId", (q) => q.eq("discordMessageId", args.discordMessageId))
    .unique();
  if (!message) return { applied: false as const, reason: "no_message" };

  const resource = await ctx.db
    .query("link_resources")
    .withIndex("by_messageId", (q) => q.eq("messageId", message._id))
    .unique();
  if (!resource) return { applied: false as const, reason: "no_resource" };

  const userId = await ensureShadowUser(ctx, {
    discordUserId: args.discordUserId,
    name: args.name ?? "member",
  });
  const changed = await setVote(ctx, resource._id, userId, args.arrow === "up");
  return { applied: changed, resourceId: resource._id };
}

async function setVote(
  ctx: MutationCtx,
  resourceId: Id<"link_resources">,
  userId: Id<"users">,
  up: boolean,
) {
  const resource = await ctx.db.get(resourceId);
  if (!resource) return false;
  const existing = await ctx.db
    .query("link_votes")
    .withIndex("by_resource_user", (q) => q.eq("resourceId", resourceId).eq("userId", userId))
    .unique();
  if (up && !existing) {
    await ctx.db.insert("link_votes", { resourceId, userId, createdAt: Date.now() });
  } else if (!up && existing) {
    await ctx.db.delete(existing._id);
  } else {
    return false;
  }
  const upvotes = Math.max(0, (resource.upvotes ?? 0) + (up ? 1 : -1));
  await ctx.db.patch(resourceId, { upvotes, hotRank: hotRankOf(upvotes, resource.createdAt) });
  return true;
}
