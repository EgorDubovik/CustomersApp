import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/context/ChatContext';
import { callsPalette } from '@/components/calls/styles';
import { entityLabel, firstName, resolveRealName } from './helpers';
import { getTaskStatusStyle } from './TaskMessageCard';
import type { ChatMember, ChatTaskItem } from './types';

interface Props {
  conversationId: number;
  pinnedTask: ChatTaskItem;
  members: ChatMember[];
  c: (typeof callsPalette)['light'];
  isDark: boolean;
  onJump: (messageId: number) => void;
}

function pinnedTitle(task: ChatTaskItem): string {
  const text = task.body?.replace(/\s+/g, ' ').trim();
  if (text) return text;
  if (task.entity) return entityLabel(task.entity);
  if (task.attachments_count > 0) return task.attachments_count > 1 ? `📷 ${task.attachments_count} photos` : '📷 Photo';
  return 'Task';
}

/** Pinned status bar shown to the task creator at the top of a conversation. */
export default function PinnedTaskBar({ conversationId, pinnedTask, members, c, isDark, onJump }: Props) {
  const { companyEmployees } = useAuth();
  const { dismissPinnedTask } = useChat();
  const st = getTaskStatusStyle(pinnedTask.task_status, isDark);
  const latestLog = pinnedTask.recent_logs[pinnedTask.recent_logs.length - 1];
  const latestAuthor = latestLog ? firstName(resolveRealName(latestLog.user_id, latestLog.user_name, members, companyEmployees)) : '';

  return (
    <Pressable
      onPress={() => onJump(pinnedTask.id)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 8,
        backgroundColor: pressed ? c.inputBg : c.card,
        borderBottomWidth: 1,
        borderBottomColor: c.divider,
      })}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: st.accent }} />
      <View style={{ backgroundColor: st.badgeBg, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 }}>
        <Text style={{ fontSize: 10, fontWeight: '700', color: st.badgeText }}>{st.label}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: c.text }} numberOfLines={1}>
          {pinnedTitle(pinnedTask)}
        </Text>
        {latestLog && (
          <Text style={{ fontSize: 11, color: c.textMuted }} numberOfLines={1}>
            {latestAuthor}: {latestLog.text}
          </Text>
        )}
      </View>
      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          dismissPinnedTask(conversationId, pinnedTask.id);
        }}
        hitSlop={10}
        accessibilityLabel="Hide task status bar"
        style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.5 : 1 })}
      >
        <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={14} tintColor={c.textFaint} />
      </Pressable>
    </Pressable>
  );
}
