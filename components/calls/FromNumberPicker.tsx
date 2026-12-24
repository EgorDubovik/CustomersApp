import React, { useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { CompanyPhone } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import DropdownMenu from './DropdownMenu';
import { formatPhoneNumber } from './helpers';
import { callsPalette } from './styles';

const MENU_WIDTH = 300;

interface Props {
  numbers: CompanyPhone[];
  selected: CompanyPhone | null;
  onSelect: (id: number) => void;
}

/**
 * The company number the dialer calls and texts from. A quiet pill: the line's colour lives
 * only in the round badge — enough to recognise the number, without competing with the dialled one.
 */
export default function FromNumberPicker({ numbers, selected, onSelect }: Props) {
  const c = useColorScheme() === 'dark' ? callsPalette.dark : callsPalette.light;
  const isDark = c === callsPalette.dark;
  const { width: screenW } = useWindowDimensions();
  const pillRef = useRef<View>(null);
  const [menuTop, setMenuTop] = useState<number | null>(null);

  if (!selected) return <Text style={{ color: c.danger, fontWeight: '600', fontSize: 15 }}>No outbound numbers</Text>;

  const canChoose = numbers.length > 1;
  // measure, not measureInWindow: on Android the latter leaves out the status bar and the menu lands on the pill
  const open = () => pillRef.current?.measure((_x, _y, _w, h, _pageX, pageY) => setMenuTop(pageY + h + 6));

  return (
    <>
      <Pressable
        ref={pillRef}
        onPress={open}
        disabled={!canChoose}
        accessibilityLabel={`Calling from ${selected.description || formatPhoneNumber(selected.phone)}`}
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            maxWidth: '100%',
            flexShrink: 1,
            paddingLeft: 6,
            paddingRight: canChoose ? 14 : 18,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.cardBorder,
          },
          pressed && { opacity: 0.7 },
        ]}
      >
        <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: selected.color || c.success }}>
          <SymbolView name={{ ios: 'phone.fill', android: 'call', web: 'call' }} size={15} tintColor="#fff" />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>
            {selected.description || formatPhoneNumber(selected.phone)}
          </Text>
          {!!selected.description && (
            <Text numberOfLines={1} style={{ color: c.textMuted, fontSize: 12 }}>
              {formatPhoneNumber(selected.phone)}
            </Text>
          )}
        </View>
        {canChoose && <SymbolView name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={14} tintColor={c.textMuted} />}
      </Pressable>

      {menuTop !== null && (
        <DropdownMenu
          top={menuTop}
          align="left"
          offsetX={Math.max(12, (screenW - MENU_WIDTH) / 2)}
          width={MENU_WIDTH}
          title="CALL FROM"
          large
          isDark={isDark}
          onClose={() => setMenuTop(null)}
          items={numbers.map((p) => ({
            key: String(p.id),
            label: p.description || formatPhoneNumber(p.phone),
            sublabel: p.description ? formatPhoneNumber(p.phone) : undefined,
            dot: p.color || c.success,
            checked: p.id === selected.id,
            onPress: () => onSelect(p.id),
          }))}
        />
      )}
    </>
  );
}
