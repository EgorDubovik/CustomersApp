import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CompanyPhone, useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import { callsPalette, callsStyles as styles } from '@/components/calls/styles';
import { formatPhoneNumber } from '@/components/calls/helpers';
import DialerView, { FROM_NUMBER_KEY } from '@/components/calls/DialerView';
import * as storage from '@/utils/storage';

/** Standalone dialer route (kept for deep links; Calls tab embeds DialerView directly). */
export default function DialerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { companyPhones } = useAuth();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

  const [pickerOpen, setPickerOpen] = useState(false);
  const callableNumbers = useMemo(() => companyPhones.filter((p) => !!p.provider && p.can_access), [companyPhones]);
  const [fromId, setFromId] = useState<number | null>(null);

  useEffect(() => {
    storage
      .getItem(FROM_NUMBER_KEY)
      .then((raw) => raw && setFromId(Number(raw)))
      .catch(() => {});
  }, []);

  const fromNumber: CompanyPhone | null =
    callableNumbers.find((p) => p.id === fromId) ?? callableNumbers.find((p) => p.is_primary) ?? callableNumbers[0] ?? null;

  const selectFrom = (id: number) => {
    setFromId(id);
    setPickerOpen(false);
    storage.setItem(FROM_NUMBER_KEY, String(id)).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={[styles.convHeader, { paddingTop: insets.top + 6, backgroundColor: c.card, borderBottomColor: c.cardBorder }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={({ pressed }) => [styles.headerBackBtn, { backgroundColor: c.inputBg }, pressed && { opacity: 0.7 }]}>
            <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }} size={16} tintColor={c.text} />
          </Pressable>

          {callableNumbers.length === 0 ? (
            <Text style={{ color: c.danger, fontWeight: '600' }}>No outbound numbers</Text>
          ) : (
            <Pressable
              onPress={() => callableNumbers.length > 1 && setPickerOpen((v) => !v)}
              style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: c.inputBg, flexShrink: 1 },
                pressed && callableNumbers.length > 1 && { opacity: 0.7 },
              ]}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: fromNumber?.color || c.success }} />
              <Text numberOfLines={1} style={{ color: c.text, fontWeight: '600', flexShrink: 1 }}>
                {fromNumber?.description || formatPhoneNumber(fromNumber?.phone)}
                {fromNumber?.description ? <Text style={{ color: c.textMuted, fontWeight: '400' }}>{'  ' + formatPhoneNumber(fromNumber.phone)}</Text> : null}
              </Text>
              {callableNumbers.length > 1 && (
                <SymbolView name={{ ios: pickerOpen ? 'chevron.up' : 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={12} tintColor={c.textMuted} />
              )}
            </Pressable>
          )}
        </View>

        {pickerOpen && (
          <View style={{ marginTop: 10, borderRadius: 14, overflow: 'hidden', backgroundColor: c.bg }}>
            {callableNumbers.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => selectFrom(p.id)}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 }, pressed && { opacity: 0.6 }]}
              >
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color || c.success }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontWeight: '600' }}>{p.description || formatPhoneNumber(p.phone)}</Text>
                  {p.description ? <Text style={{ color: c.textMuted, fontSize: 12 }}>{formatPhoneNumber(p.phone)}</Text> : null}
                </View>
                {p.id === fromNumber?.id && <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={16} tintColor={c.success} />}
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <DialerView fromNumber={fromNumber} />
    </View>
  );
}
