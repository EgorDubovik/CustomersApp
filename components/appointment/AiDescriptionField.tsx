import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { API_URL } from '@/constants/Config';
import { palette, styles } from './styles';

const NEON = ['#22D3EE', '#8B5CF6', '#E879F9'] as const;
const BEAM_HEIGHT = 44;

const REVEAL_TICKS = 36;
const REVEAL_TICK_MS = 28;
const GLYPHS = '01<>/\\#%&*+=[]{}';

/** The first part of the text with a few still "undecoded" characters at its end. */
function decodeFrame(text: string, tick: number) {
  const shown = Math.floor((text.length * tick) / REVEAL_TICKS);
  const noise = text
    .slice(shown, shown + 8)
    .replace(/\S/g, () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]);
  return text.slice(0, shown) + noise;
}

interface Props {
  value: string;
  onChange: (text: string) => void;
  /** Service title — context for the report */
  title: string;
  token: string | null;
  isDark: boolean;
}

/**
 * Service description that AI turns into a professional report. The button sits in the label row
 * and takes no space of its own; the field itself shows the work: a light runs around the border,
 * a beam scans the text, then the report gets decoded in place. Undo brings the typed text back.
 */
export default function AiDescriptionField({ value, onChange, title, token, isDark }: Props) {
  const c = isDark ? palette.dark : palette.light;
  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const accent = isDark ? '#FFFFFF' : '#5B21B6';

  const inputRef = useRef<TextInput>(null);
  const [loading, setLoading] = useState(false);
  /** What the field shows while the report is being decoded; `value` already holds the whole report */
  const [reveal, setReveal] = useState<string | null>(null);
  /** The text the last report was made from */
  const [original, setOriginal] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const busy = loading || reveal !== null;
  const hasText = value.trim().length > 0;

  // Closing the form unmounts the field: a late answer must not land in the next service
  const alive = useRef(true);
  const revealTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (revealTimer.current) clearInterval(revealTimer.current);
    };
  }, []);

  // ─── Animation ─────────────────────────────────────────────────────────────
  const glow = useSharedValue(0);
  const spin = useSharedValue(0);
  const scan = useSharedValue(0);

  useEffect(() => {
    if (busy) {
      glow.value = withTiming(1, { duration: 250 });
      spin.value = 0;
      spin.value = withRepeat(withTiming(1, { duration: 2200, easing: Easing.linear }), -1);
    } else {
      // The border stays lit for a moment over the finished report
      glow.value = withDelay(500, withTiming(0, { duration: 700 }, () => cancelAnimation(spin)));
    }
  }, [busy, glow, spin]);

  useEffect(() => {
    if (!loading) {
      cancelAnimation(scan);
      return;
    }
    scan.value = 0;
    scan.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1);
  }, [loading, scan]);

  // A square larger than the field in any direction: turning it runs the colours along the border
  const ring = Math.ceil(Math.hypot(size.width, size.height));
  const ringStyle = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const beamStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: -BEAM_HEIGHT + scan.value * (size.height + BEAM_HEIGHT) }] }),
    [size.height],
  );
  const sparkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.18 * glow.value * Math.sin(spin.value * Math.PI * 4) }],
  }));

  // ─── Actions ───────────────────────────────────────────────────────────────
  const revealReport = (report: string) => {
    let tick = 0;
    setReveal('');
    revealTimer.current = setInterval(() => {
      tick += 1;
      if (tick < REVEAL_TICKS) {
        setReveal(decodeFrame(report, tick));
        return;
      }
      if (revealTimer.current) clearInterval(revealTimer.current);
      revealTimer.current = null;
      setReveal(null);
    }, REVEAL_TICK_MS);
  };

  const generate = async () => {
    if (busy || !token) return;
    if (!hasText) {
      inputRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/jobs/generate-report`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description: value }),
      });
      if (!response.ok) throw new Error(`AI generation request failed: status ${response.status}`);
      const { report } = await response.json();
      if (!report) throw new Error('AI response is missing the report field');
      if (!alive.current) return;
      setOriginal(value);
      onChange(report);
      revealReport(report);
    } catch (err: any) {
      if (!alive.current) return;
      console.error(err);
      Alert.alert('Error', err.message || 'AI failed to generate answer');
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  const undo = () => {
    if (original === null) return;
    onChange(original);
    setOriginal(null);
  };

  return (
    <View>
      <View style={s.labelRow}>
        <Text style={[styles.formLabel, { color: c.textMuted, marginBottom: 0, flex: 1 }]}>Description</Text>

        {original !== null && !busy && (
          <Pressable onPress={undo} hitSlop={8} style={({ pressed }) => [s.undo, pressed && { opacity: 0.5 }]}>
            <SymbolView name={{ ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' }} size={13} tintColor={c.textMuted} />
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>Undo</Text>
          </Pressable>
        )}

        <Pressable
          onPress={generate}
          disabled={busy}
          hitSlop={{ top: 10, bottom: 6, left: 8, right: 8 }}
          accessibilityLabel="Generate a report from the description with AI"
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : hasText || busy ? 1 : 0.45 })}
        >
          <LinearGradient colors={NEON} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.pillBorder}>
            {/* See-through, so the gradient fills the button and not only its border */}
            <View style={[s.pill, { backgroundColor: isDark ? 'rgba(11,18,32,0.5)' : 'rgba(255,255,255,0.72)' }]}>
              <Animated.View style={sparkStyle}>
                <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} size={13} tintColor={accent} />
              </Animated.View>
              <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.3, color: accent }}>
                {busy ? 'Generating…' : 'AI Generate'}
              </Text>
            </View>
          </LinearGradient>
        </Pressable>
      </View>

      <View
        style={[s.frame, { backgroundColor: c.cardBorder }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize({ width, height });
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', width: ring, height: ring, left: (size.width - ring) / 2, top: (size.height - ring) / 2 }, ringStyle]}
        >
          <LinearGradient
            colors={['transparent', NEON[0], NEON[1], NEON[2], 'transparent']}
            locations={[0.1, 0.35, 0.5, 0.65, 0.9]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <View style={[s.inner, { backgroundColor: cardBg }]}>
          <TextInput
            ref={inputRef}
            style={[s.input, { backgroundColor: c.inputBg, color: loading ? c.textMuted : c.text }]}
            placeholder="Enter service description..."
            placeholderTextColor={c.textMuted}
            multiline
            editable={!busy}
            value={reveal ?? value}
            onChangeText={(text) => {
              if (!busy) onChange(text);
            }}
          />
          {loading && (
            <Animated.View pointerEvents="none" style={[s.beam, beamStyle]}>
              <LinearGradient colors={['rgba(139,92,246,0)', 'rgba(34,211,238,0.28)']} style={{ flex: 1 }} />
              <LinearGradient colors={NEON} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 1.5 }} />
            </Animated.View>
          )}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillBorder: { borderRadius: 999, padding: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 999 },
  frame: { borderRadius: 10, padding: 1.5, overflow: 'hidden' },
  inner: { borderRadius: 8.5, overflow: 'hidden' },
  input: { minHeight: 88, maxHeight: 200, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, textAlignVertical: 'top' },
  beam: { position: 'absolute', left: 0, right: 0, top: 0, height: BEAM_HEIGHT },
});
