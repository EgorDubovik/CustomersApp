import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/context/ChatContext';
import { callsPalette } from '@/components/calls/styles';
import { useRefreshControlKey } from '@/hooks/useRefreshControlKey';
import { entityLabel, firstName, listTime, resolveRealName } from './helpers';
import { getTaskStatusStyle } from './TaskMessageCard';
import type { ChatTaskItem } from './types';

interface Props {
  visible: boolean;
  onClose: () => void;
  c: (typeof callsPalette)['light'];
  isDark: boolean;
}

function taskSummary(task: ChatTaskItem): string {
  const text = task.body?.replace(/\s+/g, ' ').trim();
  if (text) return text;
  if (task.entity) return entityLabel(task.entity);
  if (task.attachments_count > 0) return task.attachments_count > 1 ? `📷 ${task.attachments_count} photos` : '📷 Photo';
  return 'Task';
}

/** Modal sheet listing active tasks (open + in_progress) assigned to the current user in chronological order. */
export default function TasksSheet({ visible, onClose, c, isDark }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { companyEmployees } = useAuth();
  const { state, loadMyTasks } = useChat();
  const [refreshing, setRefreshing] = useState(false);
  const refreshKey = useRefreshControlKey();

  useEffect(() => {
    if (visible && (state.myTasksStatus === 'idle' || state.myTasksStatus === 'error')) {
      void loadMyTasks();
    }
  }, [visible, state.myTasksStatus, loadMyTasks]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadMyTasks();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingTop: Platform.OS === 'android' ? insets.top + 14 : 14,
            paddingBottom: 14,
            backgroundColor: c.card,
            borderBottomWidth: 1,
            borderBottomColor: c.divider,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <SymbolView name={{ ios: 'checklist', android: 'checklist', web: 'checklist' }} size={20} tintColor={c.primary} />
            <Text style={{ fontSize: 18, fontWeight: '800', color: c.text }}>My Tasks</Text>
            <View style={{ backgroundColor: c.primaryMuted, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.primary }}>{state.myTasks.length}</Text>
            </View>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ fontSize: 16, color: c.primary, fontWeight: '600' }}>Close</Text>
          </Pressable>
        </View>

        {state.myTasksStatus === 'loading' && state.myTasks.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={c.primary} />
          </View>
        ) : (
          <FlatList
            data={state.myTasks}
            keyExtractor={(item) => String(item.id)}
            refreshControl={<RefreshControl key={refreshKey} refreshing={refreshing} onRefresh={refresh} tintColor={c.primary} />}
            contentContainerStyle={{ padding: 14, paddingBottom: Math.max(insets.bottom, 14) + 14, gap: 10, flexGrow: 1 }}
            ListEmptyComponent={
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60 }}>
                <Text style={{ color: c.textMuted, fontSize: 14 }}>
                  {state.myTasksStatus === 'error' ? 'Failed to load tasks. Pull to retry.' : 'No active tasks assigned to you.'}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const st = getTaskStatusStyle(item.task_status, isDark);
              const members = state.conversations[item.conversation_id]?.members ?? [];
              const fromName = resolveRealName(item.creator_id, item.creator_name, members, companyEmployees);
              return (
                <Pressable
                  onPress={() => {
                    onClose();
                    router.push(`/chat/${item.conversation_id}?m=${item.id}` as any);
                  }}
                  style={({ pressed }) => ({
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.cardBorder,
                    backgroundColor: pressed ? c.inputBg : c.card,
                    padding: 12,
                    gap: 6,
                  })}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
                      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: item.creator_color || c.primary }} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: c.textSecondary, flexShrink: 1 }} numberOfLines={1}>
                        From {fromName}
                      </Text>
                      <Text style={{ fontSize: 11, color: c.textFaint }}>{listTime(item.created_at)}</Text>
                    </View>
                    <View style={{ backgroundColor: st.badgeBg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: st.badgeText }}>{st.label}</Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: 14, color: c.text, lineHeight: 19 }} numberOfLines={2}>
                    {taskSummary(item)}
                  </Text>

                  {item.recent_logs.length > 0 && (
                    <View style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: c.divider, gap: 2 }}>
                      {item.recent_logs.map((log) => {
                        const authorFirst = firstName(resolveRealName(log.user_id, log.user_name, members, companyEmployees));
                        return (
                          <Text
                            key={log.id}
                            numberOfLines={1}
                            style={{ fontSize: 12, color: log.is_system ? c.textMuted : c.textSecondary, fontStyle: log.is_system ? 'italic' : 'normal' }}
                          >
                            <Text style={{ fontWeight: '700', fontStyle: 'normal', color: c.text }}>{authorFirst}: </Text>
                            {log.text}
                          </Text>
                        );
                      })}
                    </View>
                  )}
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </Modal>
  );
}
