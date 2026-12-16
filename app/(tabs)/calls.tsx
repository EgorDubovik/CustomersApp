import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useSocket, useSocketEvent } from '@/context/SocketContext';
import { useColorScheme } from '@/components/useColorScheme';
import { useRefreshControlKey } from '@/hooks/useRefreshControlKey';
import CallsSettingsModal, { phoneKey } from '@/components/calls/CallsSettingsModal';
import ConversationItem from '@/components/calls/ConversationItem';
import DialerView, { FROM_NUMBER_KEY } from '@/components/calls/DialerView';
import DropdownMenu from '@/components/calls/DropdownMenu';
import { KeypadIcon } from '@/components/calls/KeypadIcon';
import * as storage from '@/utils/storage';
import { outboundCallsSupported } from '@/utils/outboundCall';
import { callsPalette, callsStyles as styles } from '@/components/calls/styles';
import { ICall, IConversation, ISmsMessage } from '@/components/calls/types';
import { applyConversationRead, applyVoicemailTranscription, formatPhoneNumber, getBusinessNumberFromCall, isCallUnread, isMessageUnread, mergeCallIntoConversation, mergeSmsIntoConversation, sortByActivity, type VoicemailTranscribedEvent } from '@/components/calls/helpers';

const PER_PAGE = 20;
const HIDDEN_PHONES_KEY = 'calls_hidden_company_phones';

export default function CallsScreen() {
  const { token, companyPhones: allCompanyPhones, mentionsUnread, fetchInitialData } = useAuth();
  // Lines I'm not assigned to don't show up here at all — no conversations, nothing to filter
  const companyPhones = useMemo(() => allCompanyPhones.filter((p) => p.can_access), [allCompanyPhones]);
  const { reconnectCount } = useSocket();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

  const [conversations, setConversations] = useState<IConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const refreshKey = useRefreshControlKey();
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const requestSeq = useRef(0);

  // ─── Company number filter (persisted; stores the HIDDEN lines so new numbers show by default)
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [hiddenPhones, setHiddenPhones] = useState<Set<string>>(new Set());

  // ─── Inline Dialer mode (switches Conversations ↔ Dialer while keeping bottom tabs)
  const [isDialerMode, setIsDialerMode] = useState(false);
  const [pickerAnchor, setPickerAnchor] = useState<{ top: number; left: number; width: number } | null>(null);
  const fromBtnRef = useRef<View>(null);
  const [fromId, setFromId] = useState<number | null>(null);
  const callableNumbers = useMemo(() => companyPhones.filter((p) => !!p.provider && p.can_access), [companyPhones]);
  const fromNumber =
    callableNumbers.find((p) => p.id === fromId) ?? callableNumbers.find((p) => p.is_primary) ?? callableNumbers[0] ?? null;

  useEffect(() => {
    storage
      .getItem(FROM_NUMBER_KEY)
      .then((raw) => raw && setFromId(Number(raw)))
      .catch(() => {});
  }, []);

  // Re-tapping the active Calls tab while in dialer mode returns to the conversations list
  useEffect(() => {
    const unsub = (navigation as any).addListener('tabPress', () => {
      if (navigation.isFocused()) {
        setPickerAnchor(null);
        setIsDialerMode(false);
      }
    });
    return unsub;
  }, [navigation]);

  const selectFrom = (id: number) => {
    setFromId(id);
    storage.setItem(FROM_NUMBER_KEY, String(id)).catch(() => {});
  };

  const openFromPicker = () => {
    if (callableNumbers.length <= 1) return;
    fromBtnRef.current?.measureInWindow((x, y, w, h) => setPickerAnchor({ top: y + h + 6, left: x, width: w }));
  };

  useEffect(() => {
    storage
      .getItem(HIDDEN_PHONES_KEY)
      .then((raw) => {
        if (raw) setHiddenPhones(new Set(JSON.parse(raw)));
      })
      .catch(() => {});
  }, []);

  const persistHidden = (next: Set<string>) => {
    setHiddenPhones(next);
    storage.setItem(HIDDEN_PHONES_KEY, JSON.stringify([...next])).catch(() => {});
  };
  const toggleHiddenPhone = (key: string) => {
    const next = new Set(hiddenPhones);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    persistHidden(next);
  };

  const visibleConversations = useMemo(() => {
    if (hiddenPhones.size === 0) return conversations;
    return conversations.filter((conv) => {
      const line = phoneKey(getBusinessNumberFromCall(conv.last_call) || conv.company_phone);
      // Legacy conversations without a known line stay visible rather than vanish
      return !line || !hiddenPhones.has(line);
    });
  }, [conversations, hiddenPhones]);

  const fetchPage = useCallback(
    // 'silent' — фоновая перезагрузка (реконнект после сна): без спиннера pull-to-refresh.
    // Программно включённый refreshing на iOS сдвигает список и может зависнуть.
    async (pageToLoad: number, searchPhone: string, mode: 'initial' | 'refresh' | 'silent' | 'more') => {
      if (!token) return;
      const seq = ++requestSeq.current;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      if (mode === 'more') setLoadingMore(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(pageToLoad), per_page: String(PER_PAGE), searchPhone });
        const response = await fetch(`${API_URL}/calls?${params}`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
        });
        if (!response.ok) throw new Error(`Server returned status code ${response.status}`);
        const data = await response.json();
        if (seq !== requestSeq.current) return; // a newer request superseded this one
        const list: IConversation[] = data.data || [];
        setConversations((prev) => {
          if (mode !== 'more') return list;
          const known = new Set(prev.map((x) => x.id));
          return [...prev, ...list.filter((x) => !known.has(x.id))];
        });
        setLastPage(data.last_page || 1);
        setPage(pageToLoad);
      } catch (err: any) {
        console.error(err);
        if (seq === requestSeq.current) setError(err.message || 'Failed to load calls.');
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [token],
  );

  useEffect(() => {
    if (token) fetchPage(1, appliedSearch, 'initial');
  }, [token, appliedSearch, fetchPage]);

  // Missed socket events after a disconnect → reload the first page silently
  useEffect(() => {
    if (reconnectCount > 0) fetchPage(1, appliedSearch, 'silent');
  }, [reconnectCount]);

  // ─── Real-time ─────────────────────────────────────────────────────────────
  useSocketEvent<{ call: ICall; customer?: { id: number; name: string } | null }>('call.updated', ({ call, customer }) => {
    if (!call?.conversation_id) return;
    setConversations((prev) => {
      const idx = prev.findIndex((x) => x.id === call.conversation_id);
      if (idx !== -1) {
        const next = prev.slice();
        next[idx] = { ...mergeCallIntoConversation(prev[idx], call), customer: prev[idx].customer ?? customer ?? null };
        return sortByActivity(next);
      }
      if (appliedSearch) return prev; // a filtered list shouldn't grow with unrelated conversations
      const fresh: IConversation = {
        id: call.conversation_id,
        customer_name: customer?.name ?? '',
        customer_phone: call.direction === 'incoming' ? call.from_number : call.to_number,
        company_phone: call.direction === 'incoming' ? call.to_number : call.from_number,
        last_call_at: call.created_at,
        last_call: call,
        last_message: null,
        calls_count: 1,
        unread_count: isCallUnread(call) ? 1 : 0,
        customer: customer ?? null,
      };
      return [fresh, ...prev];
    });
  });

  useSocketEvent<VoicemailTranscribedEvent>('call.voicemail.transcribed', (event) => {
    if (!event?.callId) return;
    setConversations((prev) => prev.map((conv) => applyVoicemailTranscription(conv, event)));
  });

  useSocketEvent<{ message: ISmsMessage; customer?: { id: number; name: string } | null }>('sms.received', ({ message, customer }) => {
    if (!message?.conversation_id) return;
    setConversations((prev) => {
      const idx = prev.findIndex((x) => x.id === message.conversation_id);
      if (idx !== -1) {
        const next = prev.slice();
        next[idx] = { ...mergeSmsIntoConversation(prev[idx], message), customer: prev[idx].customer ?? customer ?? null };
        return sortByActivity(next);
      }
      if (appliedSearch) return prev;
      const fresh: IConversation = {
        id: message.conversation_id,
        customer_name: customer?.name ?? '',
        customer_phone: message.direction === 'inbound' ? message.from_number : message.to_number,
        company_phone: message.direction === 'inbound' ? message.to_number : message.from_number,
        last_call_at: message.created_at,
        last_call: null,
        last_message: message,
        calls_count: 0,
        unread_count: isMessageUnread(message) ? 1 : 0,
        customer: customer ?? null,
      };
      return [fresh, ...prev];
    });
  });

  useSocketEvent<VoicemailTranscribedEvent>('call.voicemail.transcribed', (event) => {
    if (!event?.callId) return;
    setConversations((prev) => prev.map((conv) => applyVoicemailTranscription(conv, event)));
  });

  // Someone changed who works which line: reload the lines and the list right away
  useSocketEvent('phone-access.changed', () => {
    if (!token) return;
    fetchInitialData(token).catch(() => {});
    fetchPage(1, appliedSearch, 'silent');
  });

  useSocketEvent<{ conversationId: string; readAt: string }>('conversation.read', ({ conversationId, readAt }) => {
    setConversations((prev) => prev.map((x) => (x.id === conversationId ? applyConversationRead(x, readAt) : x)));
  });

  useSocketEvent<{ conversationId: string; customer: NonNullable<IConversation['customer']> }>('conversation.customer.linked', ({ conversationId, customer }) => {
    if (!customer) return;
    setConversations((prev) => prev.map((x) => (x.id === conversationId ? { ...x, customer, customer_name: customer.name } : x)));
  });

  const submitSearch = () => setAppliedSearch(search.trim());
  const clearSearch = () => {
    setSearch('');
    setAppliedSearch('');
  };

  const loadMore = () => {
    if (loading || loadingMore || refreshing || page >= lastPage) return;
    fetchPage(page + 1, appliedSearch, 'more');
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {/* Header + search / outbound caller-ID picker */}
      <View style={styles.searchWrap}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: isDialerMode ? 4 : 10, gap: 10 }}>
          {isDialerMode ? (
            <View style={{ flex: 1, minWidth: 0 }}>
              {callableNumbers.length === 0 ? (
                <Text style={{ color: c.danger, fontWeight: '600', fontSize: 15 }}>No outbound numbers</Text>
              ) : (() => {
                const lineColor = fromNumber?.color || c.success;
                return (
                  <Pressable
                    ref={fromBtnRef}
                    onPress={openFromPicker}
                    style={({ pressed }) => [
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        width: '100%',
                        gap: 10,
                        paddingLeft: 10,
                        paddingRight: 12,
                        paddingVertical: 8,
                        borderRadius: 14,
                        backgroundColor: isDark ? `${lineColor}26` : `${lineColor}1A`,
                      },
                      pressed && callableNumbers.length > 1 && { opacity: 0.75 },
                    ]}
                  >
                    <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: lineColor }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>
                        {fromNumber?.description || formatPhoneNumber(fromNumber?.phone)}
                      </Text>
                      {fromNumber?.description ? (
                        <Text numberOfLines={1} style={{ color: c.textSecondary, fontSize: 13, fontWeight: '500', marginTop: 1 }}>
                          {formatPhoneNumber(fromNumber.phone)}
                        </Text>
                      ) : null}
                    </View>
                    {callableNumbers.length > 1 && (
                      <SymbolView
                        name={{ ios: pickerAnchor !== null ? 'chevron.up' : 'chevron.down', android: 'expand_more', web: 'expand_more' }}
                        size={12}
                        tintColor={lineColor}
                      />
                    )}
                  </Pressable>
                );
              })()}
            </View>
          ) : (
            <Text style={{ fontSize: 26, fontWeight: '800', color: c.text }}>Calls</Text>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {/* Звонок с номера компании. Вкладка Calls есть только у админов и диспетчеров,
                так что техникам кнопка не видна; звонки из приложения пока только на iPhone. */}
            {outboundCallsSupported && (
              <Pressable
                onPress={() => {
                  setPickerAnchor(null);
                  setIsDialerMode((prev) => !prev);
                }}
                hitSlop={8}
                accessibilityLabel={isDialerMode ? 'Back to Conversations' : 'Keypad'}
                style={({ pressed }) => [
                  styles.headerIconBtn,
                  { backgroundColor: isDialerMode ? c.primary : '#22C55E' },
                  pressed && { opacity: 0.6 },
                ]}
              >
                {isDialerMode ? (
                  <SymbolView
                    name={{ ios: 'bubble.left.and.bubble.right.fill', android: 'forum', web: 'forum' }}
                    size={17}
                    tintColor="#fff"
                  />
                ) : (
                  <KeypadIcon size={18} color="#fff" />
                )}
              </Pressable>
            )}

            {!isDialerMode && (
              <>
                {/* Mentions: comments where I was @mentioned or got a reply — badge = unread */}
                <Pressable
                  onPress={() => router.push('/mentions' as any)}
                  hitSlop={8}
                  accessibilityLabel="Mentions"
                  style={({ pressed }) => [styles.headerIconBtn, { backgroundColor: mentionsUnread ? c.primaryMuted : c.card }, pressed && { opacity: 0.6 }]}
                >
                  <SymbolView name={{ ios: 'at', android: 'alternate_email', web: 'alternate_email' }} size={19} tintColor={mentionsUnread ? c.primary : c.textMuted} />
                  {mentionsUnread > 0 && (
                    <View style={[styles.headerIconBadge, { backgroundColor: c.danger }]}>
                      <Text style={{ fontSize: 9, fontWeight: '800', color: '#fff' }}>{mentionsUnread > 99 ? '99+' : mentionsUnread}</Text>
                    </View>
                  )}
                </Pressable>
                <Pressable onPress={() => setSettingsVisible(true)} hitSlop={8} style={({ pressed }) => [styles.headerIconBtn, { backgroundColor: hiddenPhones.size ? c.primaryMuted : c.card }, pressed && { opacity: 0.6 }]}>
                  <SymbolView name={{ ios: 'line.3.horizontal.decrease.circle', android: 'filter_list', web: 'filter_list' }} size={20} tintColor={hiddenPhones.size ? c.primary : c.textMuted} />
                  {hiddenPhones.size > 0 && (
                    <View style={[styles.headerIconBadge, { backgroundColor: c.primary }]}>
                      <Text style={{ fontSize: 9, fontWeight: '800', color: '#fff' }}>{hiddenPhones.size}</Text>
                    </View>
                  )}
                </Pressable>
              </>
            )}
          </View>
        </View>

        {isDialerMode && pickerAnchor !== null && (
          <DropdownMenu
            top={pickerAnchor.top}
            align="left"
            offsetX={pickerAnchor.left}
            width={pickerAnchor.width}
            title="CALL FROM"
            large
            isDark={isDark}
            onClose={() => setPickerAnchor(null)}
            items={callableNumbers.map((p) => {
              const lineColor = p.color || c.success;
              const isSelected = p.id === fromNumber?.id;
              return {
                key: String(p.id),
                label: p.description || formatPhoneNumber(p.phone),
                sublabel: p.description ? formatPhoneNumber(p.phone) : undefined,
                dot: lineColor,
                checked: isSelected,
                highlightBg: isSelected ? (isDark ? `${lineColor}22` : `${lineColor}14`) : undefined,
                onPress: () => selectFrom(p.id),
              };
            })}
          />
        )}

        {!isDialerMode && (
          <View style={[styles.searchInputRow, { backgroundColor: c.card, borderColor: c.cardBorder }]}>
            <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={16} tintColor={c.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={submitSearch}
              placeholder="Search by phone or name"
              placeholderTextColor={c.textFaint}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.searchInput, { color: c.text }]}
            />
            {search.length > 0 && (
              <Pressable onPress={clearSearch} hitSlop={8}>
                <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} size={16} tintColor={c.textMuted} />
              </Pressable>
            )}
          </View>
        )}
      </View>

      {isDialerMode && <DialerView fromNumber={fromNumber} embedded />}

      <View style={{ flex: 1, display: isDialerMode ? 'none' : 'flex' }}>
        {loading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={c.primary} />
          </View>
        ) : error ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
            <SymbolView name={{ ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }} size={40} tintColor={c.danger} />
            <Text style={{ color: c.textMuted, textAlign: 'center' }}>{error}</Text>
            <Pressable onPress={() => fetchPage(1, appliedSearch, 'initial')} style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, backgroundColor: c.primary }}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>Try Again</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={visibleConversations}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <ConversationItem conv={item} companyPhones={companyPhones} isDark={isDark} onPress={() => router.push(`/conversation/${item.id}` as any)} />
            )}
            contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24 }}
            keyboardDismissMode="on-drag"
            refreshControl={<RefreshControl key={refreshKey} refreshing={refreshing} onRefresh={() => fetchPage(1, appliedSearch, 'refresh')} tintColor={c.primary} />}
            onEndReached={loadMore}
            onEndReachedThreshold={0.4}
            ListEmptyComponent={
              <View style={{ alignItems: 'center', paddingTop: 60, gap: 8 }}>
                <SymbolView name={{ ios: 'phone.badge.waveform', android: 'call', web: 'call' }} size={36} tintColor={c.textFaint} />
                <Text style={{ color: c.textMuted, fontWeight: '600' }}>
                  {appliedSearch ? 'No conversations match your search' : hiddenPhones.size && conversations.length ? 'All conversations are hidden by the number filter' : 'No calls yet'}
                </Text>
              </View>
            }
            ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 12 }} color={c.primary} /> : null}
          />
        )}
      </View>

      <CallsSettingsModal
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        companyPhones={companyPhones}
        hiddenPhones={hiddenPhones}
        onToggle={toggleHiddenPhone}
        onShowAll={() => persistHidden(new Set())}
        isDark={isDark}
      />
    </View>
  );
}
