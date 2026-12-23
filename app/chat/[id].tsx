import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/context/ChatContext';
import { useToast } from '@/context/ToastContext';
import { useColorScheme } from '@/components/useColorScheme';
import ChatAvatar, { presenceDotColor, presenceLabel } from '@/components/chat/ChatAvatar';
import ChatComposer from '@/components/chat/ChatComposer';
import ChatHeader from '@/components/chat/ChatHeader';
import MessageItem, { HIGHLIGHT_FADE_MS } from '@/components/chat/MessageItem';
import PhotoViewer from '@/components/chat/PhotoViewer';
import PinnedTaskBar from '@/components/chat/PinnedTaskBar';
import { conversationTitle, dayLabel, directPeer, isSameDay, makeNameLookup, startsNewRun } from '@/components/chat/helpers';
import { TYPING_VISIBLE_MS } from '@/components/chat/reducer';
import type { ChatAttachment, ChatMessage, ChatReactionCode } from '@/components/chat/types';
import { callsPalette } from '@/components/calls/styles';
import type { BubbleAction } from '@/components/calls/HoldableBubble';

/** How many older pages we pull looking for a linked message (`?m=`). */
const JUMP_MAX_PAGES = 10;
const HIGHLIGHT_MS = 2500;
/** A tap on a reply's quote: the highlight fades in and, once full, right away fades out. */
const REPLY_HIGHLIGHT_MS = HIGHLIGHT_FADE_MS;

/** Who is typing right now; re-renders every second while somebody is, to drop stale marks. */
function useTypingUsers(typing: Record<number, number> | undefined): number[] {
  const [now, setNow] = useState(() => Date.now());
  const hasRecent = !!typing && Object.values(typing).some((at) => Date.now() - at < TYPING_VISIBLE_MS);
  useEffect(() => {
    setNow(Date.now());
    if (!hasRecent) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [typing, hasRecent]);
  return typing ? Object.entries(typing).filter(([, at]) => now - at < TYPING_VISIBLE_MS).map(([id]) => Number(id)) : [];
}

export default function ChatThreadScreen() {
  const params = useLocalSearchParams<{ id: string; m?: string }>();
  const conversationId = Number(params.id);
  const jumpTo = params.m ? Number(params.m) : null;
  const router = useRouter();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const { companyEmployees } = useAuth();
  const { showToast } = useToast();
  const { state, myUserId, api, setActive, loadConversation, loadMessages, markRead, send, discardPending, deleteMessage, toggleReaction, upsertConversation } = useChat();

  const conversation = state.conversations[conversationId];
  const thread = state.threads[conversationId];
  const [missing, setMissing] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [viewer, setViewer] = useState<{ photos: ChatAttachment[]; index: number } | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [focused, setFocused] = useState(true);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  // The chat on screen: its messages don't pile up as unread and its pushes don't show a banner
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      setActive(conversationId);
      return () => {
        setFocused(false);
        setActive(null);
      };
    }, [conversationId, setActive]),
  );

  useEffect(() => {
    if (!conversation) loadConversation(conversationId).then((conv) => !conv && setMissing(true));
    void loadMessages(conversationId);
  }, [conversationId]);

  // Read whatever arrives while the chat is in front of you
  const lastId = thread?.items.length ? thread.items[thread.items.length - 1].id : 0;
  useEffect(() => {
    if (focused && thread?.status === 'success' && AppState.currentState === 'active') markRead(conversationId);
  }, [focused, lastId, thread?.status, conversationId, markRead]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && focused && markRead(conversationId));
    return () => sub.remove();
  }, [focused, conversationId, markRead]);

  const name = useMemo(() => makeNameLookup(conversation?.members ?? [], companyEmployees, myUserId), [conversation?.members, companyEmployees, myUserId]);
  const typingIds = useTypingUsers(state.typing[conversationId]);

  // Newest first — the list is inverted so the latest message sits at the bottom
  const items = useMemo(() => (thread?.items ?? []).slice().reverse(), [thread?.items]);

  // ─── Jump to a message: a linked one (from "Discussed in") or the one a reply quotes ───
  // Scrolls it to the middle of the screen (loading older pages if it isn't loaded yet)
  // and briefly highlights it.
  const [jumpTarget, setJumpTarget] = useState<{ id: number; delay: number; highlightMs: number } | null>(
    jumpTo ? { id: jumpTo, delay: 250, highlightMs: HIGHLIGHT_MS } : null,
  );
  const jumpPages = useRef(0);
  const highlightTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => highlightTimers.current.forEach(clearTimeout), []);

  const jumpToReply = useCallback((messageId: number) => {
    jumpPages.current = 0;
    setJumpTarget({ id: messageId, delay: 0, highlightMs: REPLY_HIGHLIGHT_MS });
  }, []);

  const jumpToTask = useCallback((messageId: number) => {
    jumpPages.current = 0;
    setJumpTarget({ id: messageId, delay: 0, highlightMs: HIGHLIGHT_MS });
  }, []);

  useEffect(() => {
    if (!jumpTo) return;
    jumpPages.current = 0;
    setJumpTarget({ id: jumpTo, delay: 250, highlightMs: HIGHLIGHT_MS });
  }, [jumpTo, conversationId]);

  useEffect(() => {
    if (!jumpTarget || thread?.status !== 'success') return;
    const index = items.findIndex((m) => m.id === jumpTarget.id);
    if (index === -1) {
      if (thread.hasMore && jumpPages.current < JUMP_MAX_PAGES) {
        if (!thread.loadingOlder) {
          jumpPages.current += 1;
          void loadMessages(conversationId, true);
        }
      } else {
        setJumpTarget(null);
        showToast({ message: 'The original message is too far back', type: 'info' });
      }
      return;
    }
    setJumpTarget(null);
    highlightTimers.current.forEach(clearTimeout);
    setHighlightId(null);
    const { delay, highlightMs } = jumpTarget;
    highlightTimers.current = [
      setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), delay),
      // Light it up once the scroll has (mostly) arrived, so the flash is actually seen
      setTimeout(() => setHighlightId(jumpTarget.id), delay + 300),
      setTimeout(() => setHighlightId(null), delay + 300 + highlightMs),
    ];
  }, [jumpTarget, items, thread?.status, thread?.hasMore, thread?.loadingOlder]);

  // ─── Actions ───────────────────────────────────────────────────────────────
  const confirmDelete = (message: ChatMessage) => {
    Alert.alert('Delete message?', 'It will be deleted for everyone in this chat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteMessage(message.id).catch((e) => showToast({ message: e.message || 'Failed to delete the message', type: 'error' })),
      },
    ]);
  };

  // Long-press menu of a message — our own menu over the dimmed chat (HoldableBubble).
  // Reply isn't here: it's a swipe of the message to the left (MessageItem).
  const getActions = useCallback(
    (message: ChatMessage): BubbleAction[] => {
      if (message.deleted || message.send_status) return [];
      const actions: BubbleAction[] = [];
      if (message.body)
        actions.push({
          key: 'copy',
          label: 'Copy text',
          icon: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
          onPress: () => {
            Clipboard.setStringAsync(message.body ?? '');
            showToast({ message: 'Copied', type: 'success' });
          },
        });
      if (message.sender_id === myUserId)
        actions.push({ key: 'delete', label: 'Delete', icon: { ios: 'trash', android: 'delete', web: 'delete' }, destructive: true, onPress: () => confirmDelete(message) });
      return actions;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myUserId],
  );

  const onReact = useCallback(
    (message: ChatMessage, code: ChatReactionCode) => {
      toggleReaction(message, code).catch((e) => showToast({ message: e.message || 'Failed to save the reaction', type: 'error' }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toggleReaction],
  );

  const onRetry = useCallback(
    (m: ChatMessage) => {
      if (!m.client_id) return;
      const peerMember = conversation?.type === 'direct' ? directPeer(conversation, myUserId) : undefined;
      const body = m.is_task ? (m.body ? `/Task ${m.body}` : '/Task ') : (m.body ?? undefined);
      discardPending(conversationId, m.client_id);
      void send({
        conversationId,
        body,
        entity: m.entity ?? undefined,
        attachments: m.attachments,
        replyTo: m.reply_to,
        clientId: m.client_id,
        taskAssigneeId: peerMember?.id,
      });
    },
    [conversationId, conversation, myUserId, send, discardPending],
  );
  const onDiscard = useCallback((m: ChatMessage) => m.client_id && discardPending(conversationId, m.client_id), [conversationId, discardPending]);
  const onOpenPhoto = useCallback((photos: ChatAttachment[], index: number) => setViewer({ photos, index }), []);

  const toggleMute = async () => {
    if (!conversation) return;
    try {
      upsertConversation(await api.setMuted(conversationId, !conversation.muted));
    } catch (e: any) {
      showToast({ message: e.message || 'Failed to change notifications', type: 'error' });
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  if (missing && !conversation) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Stack.Screen options={{ headerShown: false }} />
        <ChatHeader c={c} title="Chat" />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: c.textMuted, textAlign: 'center' }}>This chat is not available. You may have been removed from it.</Text>
        </View>
      </View>
    );
  }

  const peer = conversation?.type === 'direct' ? directPeer(conversation, myUserId) : undefined;
  const peerPresence = peer?.active ? companyEmployees.find((e) => Number(e.id) === Number(peer.id))?.status : undefined;
  const typingText = typingIds.length
    ? conversation?.type === 'group'
      ? `${typingIds.map((id) => name(id)).join(', ')} ${typingIds.length > 1 ? 'are' : 'is'} typing…`
      : 'typing…'
    : '';
  const subtitle =
    typingText ||
    (conversation?.type === 'group'
      ? `${conversation.members.length} members`
      : peer && !peer.active
        ? 'deactivated'
        : peer
          ? presenceLabel(peerPresence)
          : '');
  const subtitleColor = typingText
    ? c.primary
    : peer?.active
      ? (presenceDotColor(peerPresence) ?? c.textMuted)
      : c.textMuted;
  const disabledReason = peer && !peer.active ? 'You can no longer write here' : undefined;
  const pinnedTask = conversation?.pinned_task;
  const dismissedPinnedId = state.dismissedPinnedTaskIds[conversationId];
  const showPinnedTask = !!conversation && !!pinnedTask && pinnedTask.creator_id === myUserId && dismissedPinnedId !== pinnedTask.id;

  const renderItem = ({ item, index }: { item: ChatMessage; index: number }) => {
    const older = items[index + 1];
    const showDay = !older || !isSameDay(item.created_at, older.created_at);
    return (
      <View>
        {showDay && (
          <View style={{ alignItems: 'center', marginVertical: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted, backgroundColor: c.card, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' }}>
              {dayLabel(item.created_at)}
            </Text>
          </View>
        )}
        <MessageItem
          message={item}
          conversation={conversation!}
          myUserId={myUserId}
          name={name}
          startsRun={startsNewRun(older, item)}
          highlighted={item.id === highlightId}
          c={c}
          getActions={getActions}
          isDark={isDark}
          onReply={setReplyTo}
          onReact={onReact}
          onQuotePress={jumpToReply}
          onOpenPhoto={onOpenPhoto}
          onRetry={onRetry}
          onDiscard={onDiscard}
        />
      </View>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ChatHeader
        c={c}
        title={conversation ? conversationTitle(conversation, myUserId) : 'Loading…'}
        subtitle={subtitle}
        subtitleColor={subtitleColor}
        leading={conversation ? <ChatAvatar conversation={conversation} myUserId={myUserId} size={34} tint={c.primary} presence={peerPresence} ringColor={c.card} /> : undefined}
        onTitlePress={conversation?.type === 'group' ? () => router.push(`/chat/info/${conversationId}` as any) : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/chat' as any))}
        right={
          conversation ? (
            <Pressable onPress={toggleMute} hitSlop={10} accessibilityLabel={conversation.muted ? 'Unmute' : 'Mute'} style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView
                name={conversation.muted ? { ios: 'bell.slash.fill', android: 'notifications_off', web: 'notifications_off' } : { ios: 'bell', android: 'notifications', web: 'notifications' }}
                size={20}
                tintColor={conversation.muted ? c.textFaint : c.textMuted}
              />
            </Pressable>
          ) : undefined
        }
      />

      {showPinnedTask && (
        <PinnedTaskBar
          conversationId={conversationId}
          pinnedTask={pinnedTask}
          members={conversation.members}
          c={c}
          isDark={isDark}
          onJump={jumpToTask}
        />
      )}

      {!conversation || !thread || (thread.status !== 'success' && thread.items.length === 0) ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          {thread?.status === 'error' ? (
            <>
              <Text style={{ color: c.textMuted }}>Failed to load messages</Text>
              <Pressable onPress={() => loadMessages(conversationId)} style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, backgroundColor: c.primary }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Try Again</Text>
              </Pressable>
            </>
          ) : (
            <ActivityIndicator size="large" color={c.primary} />
          )}
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={items}
          inverted
          keyExtractor={(m) => (m.client_id && m.id < 0 ? `p-${m.client_id}` : String(m.id))}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, flexGrow: 1, justifyContent: 'flex-end' }}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          onEndReached={() => loadMessages(conversationId, true)}
          onEndReachedThreshold={0.5}
          onScrollToIndexFailed={({ index }) => setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5 }), 300)}
          ListFooterComponent={thread.loadingOlder ? <ActivityIndicator style={{ marginVertical: 12 }} color={c.primary} /> : null}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 60, transform: [{ scaleY: -1 }] }}>
              <Text style={{ color: c.textMuted }}>No messages yet. Say hi 👋</Text>
            </View>
          }
        />
      )}

      {!!conversation && (
        <ChatComposer
          conversationId={conversationId}
          c={c}
          name={name}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          disabledReason={disabledReason}
          allowTasks={conversation.type === 'direct' && !!peer && peer.id !== myUserId}
          taskAssigneeId={peer?.id}
          taskAssigneeName={peer?.name}
        />
      )}

      <PhotoViewer photos={viewer?.photos ?? []} index={viewer?.index ?? null} onClose={() => setViewer(null)} />
    </KeyboardAvoidingView>
  );
}
