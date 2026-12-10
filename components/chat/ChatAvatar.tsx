import React from 'react';
import { Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { directPeer, initials } from './helpers';
import type { ChatConversation } from './types';

const FALLBACK_COLOR = '#94A3B8';

export const PRESENCE_DOT_COLORS: Record<string, string> = {
  online: '#22C55E',
  'on-call': '#EF4444',
  away: '#F59E0B',
};

export function presenceDotColor(status?: string | null): string | null {
  if (!status) return null;
  return PRESENCE_DOT_COLORS[status] ?? null;
}

export function presenceLabel(status?: string | null): string {
  if (status === 'online') return 'Online';
  if (status === 'on-call') return 'On a call';
  if (status === 'away') return 'Away';
  return 'Offline';
}

/** A colleague: initials on their employee colour — the same colour as in the schedule. */
export function PersonAvatar({
  name,
  color,
  size = 44,
  presence,
  ringColor = '#FFFFFF',
}: {
  name: string;
  color?: string | null;
  size?: number;
  presence?: string | null;
  ringColor?: string;
}) {
  const dotColor = presenceDotColor(presence);
  const dotSize = Math.max(10, Math.round(size * 0.28));

  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color || FALLBACK_COLOR, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.36 }}>{initials(name)}</Text>
      </View>
      {dotColor && (
        <View
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
            backgroundColor: dotColor,
            borderWidth: 2,
            borderColor: ringColor,
          }}
        />
      )}
    </View>
  );
}

/** A chat: the other person in a direct chat, a group icon otherwise. */
export default function ChatAvatar({
  conversation,
  myUserId,
  size = 44,
  tint,
  presence,
  ringColor,
}: {
  conversation: ChatConversation;
  myUserId: number;
  size?: number;
  tint: string;
  presence?: string | null;
  ringColor?: string;
}) {
  if (conversation.type === 'direct') {
    const peer = directPeer(conversation, myUserId);
    return <PersonAvatar name={peer?.name ?? '?'} color={peer?.color} size={size} presence={presence} ringColor={ringColor} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tint + '22', alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name={{ ios: 'person.3.fill', android: 'groups', web: 'groups' }} size={size * 0.45} tintColor={tint} />
    </View>
  );
}
