import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/context/ChatContext';
import { useToast } from '@/context/ToastContext';
import { useColorScheme } from '@/components/useColorScheme';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { callsPalette, callsStyles as styles } from '@/components/calls/styles';
import ChatAvatar, { PersonAvatar } from './ChatAvatar';
import { conversationTitle, directPeer, entityLabel, listTime, parseTaskDraft, TASK_PREFIX } from './helpers';
import { sortConversations } from './reducer';
import type { ChatConversation, ChatEntityRef, ChatMention } from './types';

const ADMIN = 1;
const TECHNICIAN = 2;
const DISPATCHER = 3;
const RECENT_LIMIT = 10;
const CIRCLE = 56;

/** `assignee` — who a `/Task` goes to; set only for a colleague or a direct chat (tasks live in direct chats). */
type Target = { kind: 'conversation' | 'user'; id: number; label: string; assignee?: { id: number; name: string } };

/** One circle of the share row: a colleague or a chat. */
type ShareItem = { key: string; target: Target; avatar: React.ReactNode };

interface Props {
  entity: ChatEntityRef;
  /** Offered first — e.g. this appointment's techs. */
  suggestedUserIds?: number[];
  /** Icon colour on the screen's own header */
  tint: string;
  /** Background of the round button (matches the screen header buttons) */
  background?: string;
}

/**
 * Chat icon in the appointment / customer header with the number of chats this record
 * was discussed in. Opens one "share" sheet, like the phone's share sheet:
 * - Suggested & recent chats, then Colleagues — horizontal rows of circles;
 * - Discussed in — the chats that already have this record; a tap picks it as well
 *   (the arrow on the right opens that chat on the message with the card);
 * - at the bottom, a message field with a send button, as in a chat.
 */
export default function ChatEntityButton({ entity, suggestedUserIds = [], tint, background }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const { api, state, myUserId, send, upsertConversation } = useChat();
  const { companyEmployees, user } = useAuth();
  const { showToast } = useToast();

  const [open, setOpen] = useState(false);
  const [mentions, setMentions] = useState<ChatMention[] | null>(null);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const commentRef = useRef<TextInput>(null);
  // The sheet is a pageSheet Modal — KeyboardAvoidingView mis-measures there and hid the comment field.
  const keyboard = useKeyboardOverlap(open);

  const loadMentions = useCallback(() => {
    if (entity.id <= 0) return;
    api
      .mentions(entity.type, entity.id)
      .then(setMentions)
      .catch(() => setMentions([]));
  }, [api, entity.type, entity.id]);

  useEffect(loadMentions, [loadMentions]);

  const close = () => {
    setOpen(false);
    setTarget(null);
    setComment('');
    setQuery('');
  };

  // ─── Who to offer ──────────────────────────────────────────────────────────
  const colleagues = useMemo(() => companyEmployees.filter((e) => e.id !== myUserId && e.active !== 0), [companyEmployees, myUserId]);
  const suggested = useMemo(() => {
    const roles = user?.roles_ids ?? [];
    // A tech mostly sends to the office; the office — to the techs on this job
    const iAmTech = roles.includes(TECHNICIAN) && !roles.includes(DISPATCHER) && !roles.includes(ADMIN);
    const ids = new Set(suggestedUserIds.filter((id) => id !== myUserId));
    if (iAmTech) colleagues.filter((e) => e.roles_ids?.includes(DISPATCHER)).forEach((e) => ids.add(e.id));
    return colleagues.filter((e) => ids.has(e.id));
  }, [colleagues, suggestedUserIds, user?.roles_ids, myUserId]);

  const q = query.trim().toLowerCase();
  const matches = (text: string) => !q || text.toLowerCase().includes(q);

  const personItem = (e: { id: number; name: string; color?: string | null }): ShareItem => ({
    key: `u-${e.id}`,
    target: { kind: 'user', id: e.id, label: e.name, assignee: { id: e.id, name: e.name } },
    avatar: <PersonAvatar name={e.name} color={e.color} size={CIRCLE} />,
  });
  const conversationTarget = (conv: ChatConversation): Target => {
    const peer = conv.type === 'direct' ? directPeer(conv, myUserId) : undefined;
    return {
      kind: 'conversation',
      id: conv.id,
      label: conversationTitle(conv, myUserId),
      assignee: peer && peer.id !== myUserId ? { id: peer.id, name: peer.name } : undefined,
    };
  };
  const chatItem = (conv: ChatConversation): ShareItem => ({
    key: `c-${conv.id}`,
    target: conversationTarget(conv),
    avatar: <ChatAvatar conversation={conv} myUserId={myUserId} size={CIRCLE} tint={c.primary} />,
  });

  // Row 1: suggested people, then recent chats (a direct chat with someone already suggested is skipped)
  const suggestedIds = new Set(suggested.map((e) => e.id));
  const recentChats = sortConversations(state.conversations)
    .filter((conv) => !(conv.type === 'direct' && suggestedIds.has(directPeer(conv, myUserId)?.id ?? -1)))
    .filter((conv) => matches(conversationTitle(conv, myUserId)))
    .slice(0, q ? 30 : RECENT_LIMIT);
  const topRow: ShareItem[] = [...suggested.filter((e) => matches(e.name)).map(personItem), ...recentChats.map(chatItem)];

  // Row 2: everyone else, without people already in row 1 (as a suggestion or a direct chat)
  const inTopRow = new Set<number>(suggestedIds);
  recentChats.forEach((conv) => conv.type === 'direct' && inTopRow.add(directPeer(conv, myUserId)?.id ?? -1));
  const peopleRow = colleagues
    .filter((e) => !inTopRow.has(e.id) && matches(e.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(personItem);

  const isSelected = (t: Target) => target?.kind === t.kind && target.id === t.id;
  const toggle = (t: Target) => setTarget(isSelected(t) ? null : t);

  // `/Task` — same as the chat composer, only when the picked target is a colleague / direct chat
  const taskAssignee = target?.assignee;
  const taskDraft = taskAssignee ? parseTaskDraft(comment) : { isTask: false, body: comment };
  const insertTaskPrefix = () => {
    if (!taskAssignee) return;
    if (!taskDraft.isTask) setComment(comment ? `${TASK_PREFIX}${comment.trimStart()}` : TASK_PREFIX);
    requestAnimationFrame(() => commentRef.current?.focus());
  };

  const doSend = async () => {
    if (!target || sending) return;
    setSending(true);
    try {
      let conversationId = target.id;
      if (target.kind === 'user') {
        const conversation = await api.openDirect(target.id);
        upsertConversation(conversation);
        conversationId = conversation.id;
      }
      const saved = await send({ conversationId, entity, body: comment.trim() || undefined, taskAssigneeId: taskAssignee?.id });
      if (!saved) throw new Error('Could not send. Try again.');
      showToast({ message: `${taskDraft.isTask ? 'Task sent' : 'Sent'} to ${target.label}`, type: 'success' });
      close();
      loadMentions();
    } catch (e: any) {
      showToast({ message: e.message || 'Could not send. Try again.', type: 'error' });
    } finally {
      setSending(false);
    }
  };

  const caption = (text: string) => (
    <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: c.textMuted, marginTop: 18, marginBottom: 10, paddingHorizontal: 16 }}>{text}</Text>
  );

  /** Horizontal row of round avatars with the name under them — like the phone's share sheet. */
  const circleRow = (items: ShareItem[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 12, gap: 4 }}>
      {items.map((it) => {
        const selected = isSelected(it.target);
        return (
          <Pressable key={it.key} onPress={() => toggle(it.target)} style={({ pressed }) => ({ width: 76, alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ padding: 3, borderRadius: CIRCLE, borderWidth: 2, borderColor: selected ? c.primary : 'transparent' }}>
              {it.avatar}
              {selected && (
                <View style={{ position: 'absolute', right: 0, bottom: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: c.primary, borderWidth: 2, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
                  <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={11} tintColor="#fff" />
                </View>
              )}
            </View>
            <Text numberOfLines={2} style={{ fontSize: 12, lineHeight: 15, textAlign: 'center', color: selected ? c.primary : c.text, fontWeight: selected ? '700' : '500' }}>
              {it.target.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const discussed = (mentions ?? []).filter((m) => matches(conversationTitle(m.conversation, myUserId)));
  const count = mentions?.length ?? 0;
  const canSend = !!target && !sending;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityLabel="Chat"
        style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: background, opacity: pressed ? 0.6 : 1 })}
      >
        <SymbolView name={{ ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' }} size={18} tintColor={tint} />
        {count > 0 && (
          <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 10, fontWeight: '800', color: '#fff' }}>{count}</Text>
          </View>
        )}
      </Pressable>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <View ref={keyboard.ref} style={{ flex: 1, backgroundColor: c.bg, paddingTop: Platform.OS === 'android' ? insets.top : 0, paddingBottom: keyboard.overlap }}>
          {/* Header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, paddingBottom: 8 }}>
            <View style={{ width: 48 }} />
            <Text style={{ fontSize: 17, fontWeight: '800', color: c.text }}>Send {entityLabel(entity)}</Text>
            <Pressable onPress={close} hitSlop={10} style={{ width: 48, alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 16, color: c.primary, fontWeight: '600' }}>Close</Text>
            </Pressable>
          </View>

          <View style={[styles.searchInputRow, { backgroundColor: c.card, borderColor: c.cardBorder, marginHorizontal: 16, marginBottom: 2 }]}>
            <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={16} tintColor={c.textMuted} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search chats and colleagues" placeholderTextColor={c.textFaint} style={[styles.searchInput, { color: c.text }]} />
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            {topRow.length > 0 && (
              <>
                {caption('SUGGESTED & RECENT')}
                {circleRow(topRow)}
              </>
            )}

            {peopleRow.length > 0 && (
              <>
                {caption('COLLEAGUES')}
                {circleRow(peopleRow)}
              </>
            )}

            {caption('DISCUSSED IN')}
            {mentions === null ? (
              <ActivityIndicator style={{ marginTop: 8 }} color={c.primary} />
            ) : discussed.length === 0 ? (
              <Text style={{ color: c.textMuted, paddingHorizontal: 16 }}>{q ? 'No matches.' : 'Not discussed yet.'}</Text>
            ) : (
              <View style={{ paddingHorizontal: 8 }}>
                {discussed.map((m) => {
                  const t = conversationTarget(m.conversation);
                  const selected = isSelected(t);
                  return (
                    <Pressable
                      key={`m-${m.conversation.id}`}
                      onPress={() => toggle(t)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingHorizontal: 8,
                        paddingVertical: 8,
                        borderRadius: 12,
                        backgroundColor: selected ? c.primaryMuted : pressed ? c.inputBg : 'transparent',
                      })}
                    >
                      <ChatAvatar conversation={m.conversation} myUserId={myUserId} size={40} tint={c.primary} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: c.text }} numberOfLines={1}>
                          {t.label}
                        </Text>
                        <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                          {m.mentions_count > 1 ? `Sent ${m.mentions_count} times · ` : ''}
                          {listTime(m.last_mentioned_at)}
                        </Text>
                      </View>
                      {selected ? (
                        <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }} size={22} tintColor={c.primary} />
                      ) : (
                        // Open that chat on the message with the card
                        <Pressable
                          onPress={() => {
                            close();
                            router.push({ pathname: '/chat/[id]', params: { id: String(m.conversation.id), m: String(m.last_message_id) } } as any);
                          }}
                          hitSlop={10}
                          accessibilityLabel="Open chat"
                          style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.inputBg, opacity: pressed ? 0.6 : 1 })}
                        >
                          <SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new', web: 'open_in_new' }} size={13} tintColor={c.textMuted} />
                        </Pressable>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Composer: the message goes together with the card */}
          {taskDraft.isTask && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.cardBorder, backgroundColor: c.primaryMuted }}>
              <SymbolView name={{ ios: 'checkmark.square.fill', android: 'check_box', web: 'check_box' }} size={14} tintColor={c.primary} />
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: c.primary }} numberOfLines={1}>
                Task → {taskAssignee?.name}
              </Text>
              <Pressable onPress={() => setComment(taskDraft.body)} hitSlop={10} accessibilityLabel="Cancel task mode">
                <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={12} tintColor={c.primary} />
              </Pressable>
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, paddingBottom: keyboard.keyboardOpen ? 12 : Math.max(insets.bottom, 28), borderTopWidth: 1, borderTopColor: c.cardBorder, backgroundColor: c.card }}>
            {taskAssignee && (
              <Pressable
                onPress={insertTaskPrefix}
                hitSlop={6}
                accessibilityLabel="Create task"
                style={({ pressed }) => ({
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: taskDraft.isTask ? c.primaryMuted : c.inputBg,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <SymbolView
                  name={{ ios: taskDraft.isTask ? 'checkmark.square.fill' : 'checkmark.square', android: 'check_box', web: 'check_box' }}
                  size={18}
                  tintColor={taskDraft.isTask ? c.primary : c.textMuted}
                />
              </Pressable>
            )}
            <TextInput
              ref={commentRef}
              value={comment}
              onChangeText={setComment}
              placeholder={target ? `Message to ${target.label}` : 'Pick a chat or colleague'}
              placeholderTextColor={c.textFaint}
              multiline
              style={{ flex: 1, minHeight: 40, maxHeight: 110, fontSize: 15, color: c.text, backgroundColor: c.inputBg, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10 }}
            />
            <Pressable
              onPress={doSend}
              disabled={!canSend}
              accessibilityLabel="Send"
              style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: target ? c.primary : c.inputBg, opacity: pressed ? 0.8 : 1 })}
            >
              {sending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <SymbolView name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }} size={18} tintColor={target ? '#fff' : c.textFaint} />
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}
