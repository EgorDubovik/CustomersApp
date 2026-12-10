import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { palette } from './styles';

export interface OnMyWayPopoverProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (withSms: boolean) => void;
  customerName?: string;
  customerPhone?: string;
  bottomOffset: number;
  maxWidth: number;
  isDark: boolean;
}

const SMS_ICON_GRADIENT = ['#4F46E5', '#7C3AED'] as const;

export default function OnMyWayPopover({
  visible,
  onClose,
  onSelect,
  customerName,
  customerPhone,
  bottomOffset,
  maxWidth,
  isDark,
}: OnMyWayPopoverProps) {
  const c = isDark ? palette.dark : palette.light;
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withSpring(1, { damping: 20, stiffness: 320, mass: 0.7 });
    } else {
      progress.value = withTiming(0, { duration: 150 }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
  }, [visible, progress]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const popoverStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value * 1.4),
    transform: [
      { translateY: (1 - progress.value) * 14 },
      { scale: 0.88 + 0.12 * progress.value },
    ],
  }));

  if (!mounted) return null;

  const glazeColor =
    Platform.OS === 'ios'
      ? isDark
        ? 'rgba(15,23,42,0.58)'
        : 'rgba(255,255,255,0.74)'
      : isDark
        ? 'rgba(15,23,42,0.95)'
        : 'rgba(255,255,255,0.96)';

  const popoverWidth = Math.min(maxWidth, 304);

  return (
    <View style={s.root} pointerEvents="box-none">
      {/* Dismissible dimmed backdrop */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityLabel="Close On My Way menu"
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? 'rgba(0,0,0,0.68)' : 'rgba(15,23,42,0.48)' },
            backdropStyle,
          ]}
        />
      </Pressable>

      {/* Floating frosted-glass popover anchored above On My Way */}
      <Animated.View
        style={[
          s.popoverAnchor,
          { bottom: bottomOffset, width: popoverWidth },
          popoverStyle,
        ]}
      >
        <View
          style={[
            s.shadowBox,
            { shadowOpacity: isDark ? 0.55 : 0.18 },
          ]}
        >
          <View
            style={[
              s.glassCard,
              {
                borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.9)',
              },
            ]}
          >
            <BlurView
              intensity={isDark ? 75 : 90}
              tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: glazeColor }]} />
            <View
              pointerEvents="none"
              style={[
                s.specularRim,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.98)' },
              ]}
            />

            {/* Header */}
            <View style={s.header}>
              <View style={s.eyebrowRow}>
                <SymbolView
                  name={{ ios: 'car.fill', android: 'local_shipping', web: 'local_shipping' }}
                  size={13}
                  tintColor={c.primary}
                />
                <Text style={[s.eyebrowText, { color: c.primary }]}>ON MY WAY</Text>
              </View>
              <Text style={[s.titleText, { color: c.text }]} numberOfLines={1}>
                {customerName ? `Notify ${customerName}?` : 'Notify client?'}
              </Text>
            </View>

            {/* Option 1: Send SMS & Start */}
            <Pressable
              onPress={() => onSelect(true)}
              style={({ pressed }) => [
                s.primaryOption,
                {
                  backgroundColor: isDark ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.10)',
                  borderColor: isDark ? 'rgba(129,140,248,0.35)' : 'rgba(99,102,241,0.22)',
                },
                pressed && { opacity: 0.78, transform: [{ scale: 0.98 }] },
              ]}
            >
              <LinearGradient
                colors={SMS_ICON_GRADIENT}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.iconCircle}
              >
                <SymbolView
                  name={{ ios: 'message.fill', android: 'sms', web: 'sms' }}
                  size={15}
                  tintColor="#FFFFFF"
                />
              </LinearGradient>
              <View style={s.optionTextCol}>
                <Text style={[s.optionTitle, { color: c.text }]}>Send SMS & Start</Text>
                <Text style={[s.optionSubtitle, { color: c.textSecondary }]} numberOfLines={1}>
                  {customerPhone ? `Text ${customerPhone}` : 'Send notification to client'}
                </Text>
              </View>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={12}
                tintColor={c.primary}
              />
            </Pressable>

            {/* Option 2: Just Update Status */}
            <Pressable
              onPress={() => onSelect(false)}
              style={({ pressed }) => [
                s.secondaryOption,
                pressed && { backgroundColor: c.inputBg, transform: [{ scale: 0.98 }] },
              ]}
            >
              <View
                style={[
                  s.iconCircle,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
                  },
                ]}
              >
                <SymbolView
                  name={{ ios: 'bell.slash.fill', android: 'notifications_off', web: 'notifications_off' }}
                  size={15}
                  tintColor={c.textSecondary}
                />
              </View>
              <View style={s.optionTextCol}>
                <Text style={[s.optionTitle, { fontWeight: '600', color: c.text }]}>
                  Just Update Status
                </Text>
                <Text style={[s.optionSubtitle, { color: c.textMuted }]} numberOfLines={1}>
                  Mark as active without SMS
                </Text>
              </View>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={12}
                tintColor={c.textMuted}
              />
            </Pressable>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
  },
  popoverAnchor: {
    position: 'absolute',
    left: 16,
    transformOrigin: 'bottom left',
  },
  shadowBox: {
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    elevation: 16,
  },
  glassCard: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
  },
  specularRim: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: StyleSheet.hairlineWidth,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 3,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  titleText: {
    fontSize: 15,
    fontWeight: '700',
  },
  primaryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: 8,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  secondaryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: 8,
    marginTop: 4,
    marginBottom: 8,
    padding: 11,
    borderRadius: 16,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTextCol: {
    flex: 1,
    gap: 1,
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  optionSubtitle: {
    fontSize: 12,
  },
});
