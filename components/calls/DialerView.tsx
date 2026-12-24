import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '@/constants/Config';
import { CompanyEmployee, CompanyPhone, useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useColorScheme } from '@/components/useColorScheme';
import { callsPalette, callsStyles as styles } from '@/components/calls/styles';
import { formatPhoneNumber } from '@/components/calls/helpers';
import { placeOutboundCall, subscribeToConnection } from '@/utils/outboundCall';

/** Тот же ключ смысла, что в вебе: диспетчер обычно звонит с одного номера — помним выбор. */
export const FROM_NUMBER_KEY = 'dialer_from_number';

const KEYPAD: { digit: string; letters: string }[] = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

/** Two buttons (backspace, clear) to the right of the number, and the same gap to its left. */
const SIDE_WIDTH = 68;

/** (954) 997-86 — номер форматируется по мере набора, как в веб-диалере. */
function formatProgressive(input: string): string {
  const d = input.replace(/\D/g, '');
  if (!d) return input;
  if (d.length <= 3) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`;
}

/**
 * Что вставили или набрали — к цифрам номера: «+1 (754) 226-4666», «754.226.4666»
 * и «17542264666» дают одно и то же. * и # оставляем, остальное выбрасываем.
 */
function normalizeTyped(text: string): string {
  const kept = text.replace(/[^\d*#]/g, '');
  const digitsOnly = kept.replace(/\D/g, '');
  if (digitsOnly.length === 11 && digitsOnly.startsWith('1') && kept === digitsOnly) return digitsOnly.slice(1);
  return /^[\d]+$/.test(kept) ? kept.slice(0, 10) : kept;
}

export interface DialerViewProps {
  fromNumber: CompanyPhone | null;
  /** When embedded inside the Calls tab, the bottom tab bar already handles the bottom safe area. */
  embedded?: boolean;
  /** Leads back to the conversations list; without it there is no such link */
  onOpenList?: () => void;
}

export default function DialerView({ fromNumber, embedded = false, onOpenList }: DialerViewProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token, user, companyEmployees } = useAuth();
  const { showToast } = useToast();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

  const [number, setNumber] = useState('');
  const [connected, setConnected] = useState(false);
  const [calling, setCalling] = useState(false);
  const [openingSms, setOpeningSms] = useState(false);
  const [showEmployees, setShowEmployees] = useState(false);
  const [employeeSearch, setEmployeeSearch] = useState('');

  useEffect(() => subscribeToConnection(setConnected), []);

  const digits = number.replace(/\D/g, '');
  const canCall = digits.length >= 10 && connected && !!fromNumber && !calling;
  const canOpenSms = digits.length >= 3 && !!fromNumber && !openingSms;

  const press = (key: string) => {
    if (/\d/.test(key) && digits.length >= 10) return;
    setNumber((prev) => prev + key);
  };

  const call = async (target: string) => {
    if (!fromNumber) return;
    setCalling(true);
    try {
      await placeOutboundCall(target, fromNumber.phone, user?.id);
      const nav = embedded ? router.push : router.replace;
      nav({ pathname: '/calls/active-call', params: { fromPhoneId: String(fromNumber.id) } } as any);
    } catch (e: any) {
      showToast({ message: e?.message || 'Could not place the call', type: 'error' });
    } finally {
      setCalling(false);
    }
  };

  const callEmployee = (emp: CompanyEmployee) => {
    if (!emp.phone) return showToast({ message: `No phone number for ${emp.name}`, type: 'error' });
    if (!connected) return showToast({ message: 'Telephony is not connected', type: 'error' });
    call(emp.phone);
  };

  // Диалог пары «набранный номер ↔ выбранный номер компании»: бэкенд найдёт его
  // или заведёт новый, а написать SMS можно уже на экране диалога.
  const openSms = async () => {
    if (!canOpenSms || !fromNumber || !token) return;
    setOpeningSms(true);
    try {
      const response = await fetch(`${API_URL}/calls/conversation/open`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_phone: number, company_phone_id: fromNumber.id }),
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      const nav = embedded ? router.push : router.replace;
      nav(`/conversation/${body.conversation_id}` as any);
    } catch {
      showToast({ message: 'Failed to open conversation', type: 'error' });
    } finally {
      setOpeningSms(false);
    }
  };

  // The number field takes the focus but never asks for a keyboard, so nothing would hide
  // the one opened by the search — it has to go before the switch.
  const closeEmployees = () => {
    Keyboard.dismiss();
    setShowEmployees(false);
  };

  const employees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    return companyEmployees.filter((e) => e.id !== user?.id && e.active !== 0 && (!q || e.name.toLowerCase().startsWith(q)));
  }, [companyEmployees, employeeSearch, user?.id]);

  const keySize = embedded ? 72 : 76;
  const keyStyle = { width: keySize, height: keySize, borderRadius: keySize / 2, alignItems: 'center', justifyContent: 'center' } as const;
  const captionStyle = { fontSize: 11, fontWeight: '600', marginTop: 3 } as const;

  const bottomPad = embedded ? (onOpenList ? 6 : 16) : insets.bottom + 20;

  return (
    <View style={{ flex: 1 }}>
      {/* ─── Number display / employee search ─── */}
      <View style={[{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: showEmployees ? 20 : 6 }, showEmployees ? { minHeight: 76 } : { flex: 1 }]}>
        {showEmployees ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' }}>
            <View style={[styles.searchInputRow, { flex: 1, backgroundColor: c.card, borderColor: c.cardBorder }]}>
              <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={16} tintColor={c.textMuted} />
              <TextInput
                value={employeeSearch}
                onChangeText={setEmployeeSearch}
                placeholder="Search employee..."
                placeholderTextColor={c.textFaint}
                autoFocus
                autoCorrect={false}
                style={[styles.searchInput, { color: c.text }]}
              />
            </View>
            <Pressable onPress={closeEmployees} hitSlop={8} style={({ pressed }) => [styles.headerIconBtn, { backgroundColor: c.card }, pressed && { opacity: 0.6 }]}>
              <SymbolView name={{ ios: 'circle.grid.3x3.fill', android: 'dialpad', web: 'dialpad' }} size={18} tintColor={c.textMuted} />
            </Pressable>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
            {/* Пустое место слева той же ширины, что кнопки справа, — чтобы номер стоял ровно по центру */}
            <View style={{ width: SIDE_WIDTH }} />
            <TextInput
              value={number ? formatProgressive(number) : ''}
              onChangeText={(text) => setNumber(normalizeTyped(text))}
              placeholder="Enter number..."
              placeholderTextColor={c.textFaint}
              showSoftInputOnFocus={false}
              autoFocus
              autoCorrect={false}
              spellCheck={false}
              textAlign="center"
              selectionColor={c.primary}
              style={{ flex: 1, fontSize: !number ? 30 : number.length >= 10 ? 30 : 36, fontWeight: '300', color: c.text, paddingVertical: 8, paddingHorizontal: 0 }}
            />
            {number ? (
              <View style={{ width: SIDE_WIDTH, flexDirection: 'row' }}>
                <Pressable
                  onPress={() => setNumber((prev) => prev.slice(0, -1))}
                  onLongPress={() => setNumber('')}
                  accessibilityLabel="Delete last digit"
                  style={({ pressed }) => [{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.5 }]}
                >
                  <SymbolView name={{ ios: 'delete.left.fill', android: 'backspace', web: 'backspace' }} size={22} tintColor={c.textMuted} />
                </Pressable>
                <Pressable
                  onPress={() => setNumber('')}
                  accessibilityLabel="Clear number"
                  style={({ pressed }) => [{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.5 }]}
                >
                  <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} size={22} tintColor={c.textFaint} />
                </Pressable>
              </View>
            ) : (
              <View style={{ width: SIDE_WIDTH }} />
            )}
          </View>
        )}
        {!connected && !showEmployees && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
            <ActivityIndicator size="small" color={c.textMuted} />
            <Text style={{ color: c.textMuted, fontSize: 12 }}>Connecting to telephony…</Text>
          </View>
        )}
      </View>

      {showEmployees ? (
        <FlatList
          data={employees}
          keyExtractor={(e) => String(e.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomPad, gap: 8 }}
          ListEmptyComponent={
            <Text style={{ color: c.textMuted, textAlign: 'center', marginTop: 40 }}>{employeeSearch ? 'No employees matching search' : 'No other employees found'}</Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => callEmployee(item)}
              style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
                pressed && { opacity: 0.7 },
              ]}
            >
              <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: item.color || c.primary }}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{item.name.slice(0, 2).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 13 }}>{item.phone ? formatPhoneNumber(item.phone) : 'No phone'}</Text>
              </View>
              <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: item.phone ? 'rgba(16,185,129,0.15)' : c.inputBg }}>
                <SymbolView name={{ ios: 'phone.fill', android: 'call', web: 'call' }} size={15} tintColor={item.phone ? c.success : c.textFaint} />
              </View>
            </Pressable>
          )}
        />
      ) : (
        <View style={{ paddingBottom: bottomPad }}>
          {/* ─── Keypad ─── */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: 30, rowGap: embedded ? 11 : 14 }}>
            {KEYPAD.map(({ digit, letters }) => (
              <View key={digit} style={{ width: '33.33%', alignItems: 'center' }}>
                <Pressable
                  onPress={() => press(digit)}
                  style={({ pressed }) => [keyStyle, { backgroundColor: pressed ? c.inputBg : c.card }]}
                >
                  <Text style={{ fontSize: embedded ? 28 : 30, fontWeight: '300', color: c.text, lineHeight: 32 }}>{digit}</Text>
                  <Text style={{ fontSize: 10, letterSpacing: 2, color: c.textMuted, height: 12 }}>{letters}</Text>
                </Pressable>
              </View>
            ))}
          </View>

          {/* ─── SMS · Call · Team: the keypad's columns, so each sits right under its digits ─── */}
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 30, marginTop: embedded ? 16 : 22 }}>
            <View style={{ width: '33.33%', alignItems: 'center' }}>
              <Pressable
                onPress={openSms}
                disabled={!canOpenSms}
                style={({ pressed }) => [keyStyle, { backgroundColor: pressed ? c.inputBg : c.card, opacity: canOpenSms ? 1 : 0.4 }]}
              >
                {openingSms ? (
                  <ActivityIndicator color={c.text} />
                ) : (
                  <>
                    <SymbolView name={{ ios: 'message.fill', android: 'sms', web: 'sms' }} size={22} tintColor={c.text} />
                    <Text style={[captionStyle, { color: c.textMuted }]}>SMS</Text>
                  </>
                )}
              </Pressable>
            </View>

            <View style={{ width: '33.33%', alignItems: 'center' }}>
              <Pressable
                onPress={() => call(number)}
                disabled={!canCall}
                style={({ pressed }) => [
                  keyStyle,
                  { backgroundColor: '#22C55E', opacity: canCall ? 1 : 0.4 },
                  pressed && { transform: [{ scale: 0.95 }] },
                ]}
              >
                {calling ? <ActivityIndicator color="#fff" /> : <SymbolView name={{ ios: 'phone.fill', android: 'call', web: 'call' }} size={28} tintColor="#fff" />}
              </Pressable>
            </View>

            <View style={{ width: '33.33%', alignItems: 'center' }}>
              <Pressable
                onPress={() => setShowEmployees(true)}
                accessibilityLabel="Call a colleague"
                style={({ pressed }) => [keyStyle, { backgroundColor: pressed ? c.inputBg : c.card }]}
              >
                <SymbolView name={{ ios: 'person.2.fill', android: 'group', web: 'group' }} size={22} tintColor={c.text} />
                <Text style={[captionStyle, { color: c.textMuted }]}>Team</Text>
              </Pressable>
            </View>
          </View>

          {/* Navigation, not dialling — so plain text apart from the keys */}
          {onOpenList && (
            <Pressable
              onPress={onOpenList}
              style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, marginTop: 14, paddingHorizontal: 16, paddingVertical: 10 },
                pressed && { opacity: 0.5 },
              ]}
            >
              <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} size={14} tintColor={c.textMuted} />
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textMuted }}>Back to conversations</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
