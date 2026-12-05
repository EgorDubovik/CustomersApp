import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/context/ChatContext';
import { useToast } from '@/context/ToastContext';
import { callsPalette } from '@/components/calls/styles';
import { linkify } from '@/utils/linkify';
import EntityCard from './EntityCard';
import { firstName, logTime, messagePreview, NameLookup, resolveRealName } from './helpers';
import type { ChatAttachment, ChatConversation, ChatMessage, ChatTaskStatus } from './types';

interface StatusStyle {
  label: string;
  accent: string;
  bg: string;
  border: string;
  badgeBg: string;
  badgeText: string;
}

export function getTaskStatusStyle(status: ChatTaskStatus, isDark: boolean): StatusStyle {
  switch (status) {
    case 'in_progress':
      return isDark
        ? { label: 'In Progress', accent: '#FBBF24', bg: 'rgba(245,158,11,0.12)', border: 'rgba(251,191,36,0.3)', badgeBg: 'rgba(245,158,11,0.22)', badgeText: '#FCD34D' }
        : { label: 'In Progress', accent: '#F59E0B', bg: '#FFFBEB', border: '#FDE68A', badgeBg: '#FEF3C7', badgeText: '#B45309' };
    case 'done':
      return isDark
        ? { label: 'Done', accent: '#34D399', bg: 'rgba(16,185,129,0.11)', border: 'rgba(52,211,153,0.28)', badgeBg: 'rgba(16,185,129,0.22)', badgeText: '#6EE7B7' }
        : { label: 'Done', accent: '#10B981', bg: '#ECFDF5', border: '#A7F3D0', badgeBg: '#D1FAE5', badgeText: '#047857' };
    default:
      return isDark
        ? { label: 'Open', accent: '#60A5FA', bg: 'rgba(59,130,246,0.13)', border: 'rgba(96,165,250,0.32)', badgeBg: 'rgba(59,130,246,0.24)', badgeText: '#93C5FD' }
        : { label: 'Open', accent: '#3B82F6', bg: '#EFF6FF', border: '#BFDBFE', badgeBg: '#DBEAFE', badgeText: '#1D4ED8' };
  }
}

interface Props {
  message: ChatMessage;
  conversation: ChatConversation;
  myUserId: number;
  name: NameLookup;
  c: (typeof callsPalette)['light'];
  isDark: boolean;
  onLongPress: () => void;
  onQuotePress?: (messageId: number) => void;
  renderPhotos: (photos: ChatAttachment[], onLongPress: () => void) => React.ReactNode;
}

/** Task card inside the chat message stream: status badge, logs, Start/Done and inline log input. */
export default function TaskMessageCard({ message, conversation, myUserId, name, c, isDark, onLongPress, onQuotePress, renderPhotos }: Props) {
  const { companyEmployees } = useAuth();
  const { startTask, completeTask, addTaskLog } = useChat();
  const { showToast } = useToast();
  const [logText, setLogText] = useState('');
  const [busy, setBusy] = useState<'start' | 'done' | 'log' | null>(null);

  const status: ChatTaskStatus = message.task_status ?? 'open';
  const st = getTaskStatusStyle(status, isDark);
  const pending = message.id < 0 || !!message.send_status;
  const isAssignee = message.assignee_id === myUserId;
  const isCreator = message.sender_id === myUserId;
  const isParticipant = isAssignee || isCreator;
  const assigneeFirst = firstName(resolveRealName(message.assignee_id, undefined, conversation.members, companyEmployees));

  const onStart = async () => {
    if (busy || pending) return;
    setBusy('start');
    try {
      await startTask(message.id);
    } catch (e: any) {
      showToast({ message: e?.message || 'Could not start task', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const onDone = async () => {
    if (busy || pending) return;
    setBusy('done');
    try {
      await completeTask(message.id);
    } catch (e: any) {
      showToast({ message: e?.message || 'Could not complete task', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const onAddLog = async () => {
    const clean = logText.trim();
    if (!clean || busy || pending) return;
    setBusy('log');
    try {
      await addTaskLog(message.id, clean);
      setLogText('');
    } catch (e: any) {
      showToast({ message: e?.message || 'Could not add task update', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      style={{
        width: status === 'in_progress' ? '100%' : undefined,
        minWidth: 240,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: st.border,
        borderLeftWidth: 4,
        borderLeftColor: st.accent,
        backgroundColor: st.bg,
        paddingHorizontal: 12,
        paddingVertical: 10,
        opacity: message.send_status === 'failed' ? 0.7 : 1,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
          <SymbolView
            name={
              status === 'done'
                ? { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }
                : { ios: 'checkmark.square.fill', android: 'check_box', web: 'check_box' }
            }
            size={15}
            tintColor={st.accent}
          />
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.text }}>Task</Text>
          {message.assignee_id != null && (
            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
              → {assigneeFirst}
            </Text>
          )}
        </View>
        <View style={{ backgroundColor: st.badgeBg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: st.badgeText }}>{st.label}</Text>
        </View>
      </View>

      {message.reply_to && (
        <Pressable
          onPress={() => message.reply_to && onQuotePress?.(message.reply_to.id)}
          onLongPress={onLongPress}
          style={({ pressed }) => ({
            borderLeftWidth: 2,
            borderLeftColor: c.primary,
            paddingLeft: 8,
            paddingVertical: 2,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.text }}>{name(message.reply_to.sender_id)}</Text>
          <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={2}>
            {messagePreview(message.reply_to, name)}
          </Text>
        </Pressable>
      )}

      {message.attachments.length > 0 && renderPhotos(message.attachments, onLongPress)}
      {message.entity && <EntityCard entity={message.entity} c={c} onLongPress={onLongPress} />}
      {!!message.body && <Text style={{ fontSize: 15, lineHeight: 20, color: c.text }}>{linkify(message.body, 't', onLongPress)}</Text>}

      {message.task_logs.length > 0 && (
        <View style={{ marginTop: 2, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.divider, gap: 4 }}>
          {message.task_logs.map((log) => {
            const authorFirst = firstName(resolveRealName(log.user_id, log.user_name, conversation.members, companyEmployees));
            return (
              <View key={log.id} style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 12, lineHeight: 16, color: log.is_system ? c.textMuted : c.text, fontStyle: log.is_system ? 'italic' : 'normal' }}>
                  <Text style={{ fontWeight: '700', fontStyle: 'normal', color: c.text }}>{authorFirst}: </Text>
                  {log.text}
                </Text>
                <Text style={{ fontSize: 10, color: c.textFaint }}>{logTime(log.created_at)}</Text>
              </View>
            );
          })}
        </View>
      )}

      {!pending && status === 'open' && isAssignee && (
        <View style={{ marginTop: 2, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.divider, flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable
            onPress={onStart}
            disabled={busy !== null}
            style={({ pressed }) => ({
              backgroundColor: c.primary,
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 8,
              opacity: busy !== null ? 0.6 : pressed ? 0.8 : 1,
            })}
          >
            {busy === 'start' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Start</Text>}
          </Pressable>
        </View>
      )}

      {!pending && status === 'in_progress' && isParticipant && (
        <View style={{ marginTop: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.divider, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TextInput
              value={logText}
              onChangeText={setLogText}
              placeholder="Add update…"
              placeholderTextColor={c.textFaint}
              maxLength={1000}
              editable={busy === null}
              returnKeyType="send"
              onSubmitEditing={onAddLog}
              style={{
                flex: 1,
                minWidth: 0,
                height: 36,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: c.cardBorder,
                backgroundColor: c.card,
                color: c.text,
                paddingHorizontal: 10,
                fontSize: 13,
              }}
            />
            <Pressable
              onPress={onAddLog}
              disabled={!logText.trim() || busy !== null}
              style={({ pressed }) => ({
                width: 36,
                height: 36,
                borderRadius: 8,
                backgroundColor: logText.trim() ? c.primary : c.inputBg,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: busy !== null ? 0.6 : pressed && logText.trim() ? 0.8 : 1,
              })}
              accessibilityLabel="Add update"
            >
              {busy === 'log' ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <SymbolView name={{ ios: 'arrow.up', android: 'send', web: 'send' }} size={16} tintColor={logText.trim() ? '#fff' : c.textMuted} />
              )}
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Pressable
              onPress={onDone}
              disabled={busy !== null}
              style={({ pressed }) => ({
                height: 34,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: c.success,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                opacity: busy !== null ? 0.6 : pressed ? 0.8 : 1,
              })}
            >
              {busy === 'done' ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }} size={14} tintColor="#fff" />
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Done</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}
