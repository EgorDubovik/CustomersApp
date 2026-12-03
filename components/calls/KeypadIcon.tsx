import { View } from 'react-native';

type Props = { size?: number; color?: string };

// Иконка номеронабирателя: сетка 3×3 без нижних углов (как кнопка «0» на клавиатуре телефона).
const ROWS = [
  [true, true, true],
  [true, true, true],
  [false, true, false],
];

export function KeypadIcon({ size = 18, color = '#fff' }: Props) {
  const gap = size * 0.1;
  const dot = size * 0.24;
  return (
    <View style={{ width: size, height: size, gap, alignItems: 'center', justifyContent: 'center' }}>
      {ROWS.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {row.map((on, i) => (
            <View
              key={i}
              style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: on ? color : 'transparent' }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
