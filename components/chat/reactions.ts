import type { ChatReaction, ChatReactionCode } from './types';

/** Standard reactions in display order — mirror of frontend/src/pages/Chat/reactions.ts. */
export const CHAT_REACTIONS: { code: ChatReactionCode; emoji: string; label: string }[] = [
  { code: 'like', emoji: '👍', label: 'Like' },
  { code: 'dislike', emoji: '👎', label: 'Dislike' },
  { code: 'heart', emoji: '❤️', label: 'Love' },
  { code: 'laugh', emoji: '😂', label: 'Haha' },
  { code: 'wow', emoji: '😮', label: 'Wow' },
  { code: 'sad', emoji: '😢', label: 'Sad' },
  { code: 'clap', emoji: '👏', label: 'Applause' },
  { code: 'fire', emoji: '🔥', label: 'Fire' },
];

export interface ReactionGroup {
  code: ChatReactionCode;
  emoji: string;
  userIds: number[];
}

/** For the chips under a message: same reactions together, in the standard order. */
export function groupReactions(reactions: ChatReaction[] | undefined): ReactionGroup[] {
  if (!reactions?.length) return [];
  return CHAT_REACTIONS.map(({ code, emoji }) => ({ code, emoji, userIds: reactions.filter((r) => r.reaction === code).map((r) => r.user_id) })).filter((g) => g.userIds.length > 0);
}

export function reactionOf(reactions: ChatReaction[] | undefined, userId: number): ChatReactionCode | null {
  return reactions?.find((r) => r.user_id === userId)?.reaction ?? null;
}

/** Reactions after `userId` set (or removed — null) their own one. Others' stay as they are. */
export function withReaction(reactions: ChatReaction[] | undefined, userId: number, reaction: ChatReactionCode | null): ChatReaction[] {
  const others = (reactions ?? []).filter((r) => r.user_id !== userId);
  return reaction ? [...others, { user_id: userId, reaction }] : others;
}
