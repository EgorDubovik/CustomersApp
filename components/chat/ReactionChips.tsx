import React from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { callsPalette } from '@/components/calls/styles';
import type { NameLookup } from './helpers';
import { groupReactions } from './reactions';
import type { ChatReaction, ChatReactionCode } from './types';

interface Props {
  reactions: ChatReaction[] | undefined;
  myUserId: number;
  name: NameLookup;
  c: (typeof callsPalette)['light'];
  onPick: (code: ChatReactionCode) => void;
}

/** Reactions under a message: a tap adds the same one or removes mine, a long press shows who reacted. */
export default function ReactionChips({ reactions, myUserId, name, c, onPick }: Props) {
  const groups = groupReactions(reactions);
  if (!groups.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
      {groups.map(({ code, emoji, userIds }) => {
        const mine = userIds.includes(myUserId);
        const names = userIds.map((id) => name(id));
        return (
          <Pressable
            key={code}
            onPress={() => onPick(code)}
            onLongPress={() => Alert.alert(emoji, names.join('\n'))}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityState={{ selected: mine }}
            accessibilityLabel={`${emoji} ${names.join(', ')}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: mine ? c.primary : c.cardBorder,
              backgroundColor: mine ? c.primary + '22' : c.card,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text style={{ fontSize: 14 }}>{emoji}</Text>
            {userIds.length > 1 && <Text style={{ fontSize: 12, fontWeight: '700', color: mine ? c.primary : c.textMuted }}>{userIds.length}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}
