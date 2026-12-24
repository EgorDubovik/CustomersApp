import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CompanyPhone, useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import { callsPalette, callsStyles as styles } from '@/components/calls/styles';
import DialerView, { FROM_NUMBER_KEY } from '@/components/calls/DialerView';
import FromNumberPicker from '@/components/calls/FromNumberPicker';
import * as storage from '@/utils/storage';

/** Standalone dialer route (kept for deep links; Calls tab embeds DialerView directly). */
export default function DialerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { companyPhones } = useAuth();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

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

          <View style={{ flex: 1, alignItems: 'center' }}>
            <FromNumberPicker numbers={callableNumbers} selected={fromNumber} onSelect={selectFrom} />
          </View>
          {/* As wide as the back button, so the number stays centred */}
          <View style={{ width: 36 }} />
        </View>
      </View>

      <DialerView fromNumber={fromNumber} />
    </View>
  );
}
