import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, SymbolViewProps } from 'expo-symbols';
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

export interface AppointmentActionBarProps {
  status: number; // 0 = Scheduled, 1 = Active, 2 = Finished
  statusActionLabel: string;
  statusIcon: SymbolViewProps['name'];
  statusLoading: boolean;
  onStatusPress: () => void;
  showTimer: boolean;
  isTimerRunning: boolean;
  timerLoading: boolean;
  onToggleTimer: () => void;
  onPayPress: () => void;
  isDark: boolean;
  bottomInset: number;
  onHeightChange: (height: number) => void;
}

const FADE_LIGHT = ['rgba(240,242,245,0)', 'rgba(240,242,245,0.72)', 'rgba(240,242,245,0.96)'] as const;
const FADE_DARK = ['rgba(15,23,42,0)', 'rgba(15,23,42,0.72)', 'rgba(15,23,42,0.96)'] as const;
const TOP_SHEEN = ['rgba(255,255,255,0.20)', 'rgba(255,255,255,0)'] as const;

export default function AppointmentActionBar({
  status,
  statusActionLabel,
  statusIcon,
  statusLoading,
  onStatusPress,
  showTimer,
  isTimerRunning,
  timerLoading,
  onToggleTimer,
  onPayPress,
  isDark,
  bottomInset,
  onHeightChange,
}: AppointmentActionBarProps) {
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (showTimer && isTimerRunning) {
      pulse.value = 0;
      pulse.value = withRepeat(
        withTiming(1, { duration: 1500, easing: Easing.out(Easing.ease) }),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => {
      cancelAnimation(pulse);
    };
  }, [showTimer, isTimerRunning, pulse]);

  const pulseRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.18 }],
    opacity: 0.45 * (1 - pulse.value),
  }));

  const statusColors =
    status === 2
      ? isDark
        ? (['#334155', '#1E293B'] as const)
        : (['#F1F5F9', '#E2E8F0'] as const)
      : status === 1
        ? isDark
          ? (['#4F46E5', '#6366F1'] as const)
          : (['#4338CA', '#4F46E5', '#6366F1'] as const)
        : isDark
          ? (['#6366F1', '#7C3AED'] as const)
          : (['#4F46E5', '#6366F1', '#7C3AED'] as const);

  const statusShadow =
    status === 2
      ? {
          shadowColor: isDark ? '#000' : '#0F172A',
          shadowOffset: { width: 0, height: isDark ? 3 : 2 },
          shadowOpacity: isDark ? 0.35 : 0.1,
          shadowRadius: isDark ? 8 : 6,
          elevation: 3,
          backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
        }
      : status === 1
        ? {
            shadowColor: '#4F46E5',
            shadowOffset: { width: 0, height: 5 },
            shadowOpacity: isDark ? 0.55 : 0.38,
            shadowRadius: 12,
            elevation: 6,
            backgroundColor: '#4F46E5',
          }
        : {
            shadowColor: '#6366F1',
            shadowOffset: { width: 0, height: 5 },
            shadowOpacity: isDark ? 0.55 : 0.4,
            shadowRadius: 12,
            elevation: 6,
            backgroundColor: '#5B54F1',
          };

  const statusBorderColor =
    status === 2
      ? isDark
        ? 'rgba(255,255,255,0.14)'
        : 'rgba(15,23,42,0.10)'
      : 'rgba(255,255,255,0.24)';

  const statusFg = status === 2 ? (isDark ? '#E2E8F0' : '#334155') : '#FFFFFF';

  const timerColors = isTimerRunning
    ? (['#EF4444', '#F43F5E'] as const)
    : isDark
      ? (['rgba(52,211,153,0.22)', 'rgba(16,185,129,0.12)'] as const)
      : (['#ECFDF5', '#D1FAE5'] as const);

  const timerShadow = isTimerRunning
    ? {
        shadowColor: '#EF4444',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: isDark ? 0.65 : 0.45,
        shadowRadius: 12,
        elevation: 6,
        backgroundColor: '#EF4444',
      }
    : {
        shadowColor: '#10B981',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: isDark ? 0.35 : 0.22,
        shadowRadius: 8,
        elevation: 3,
        backgroundColor: isDark ? 'rgba(16,185,129,0.16)' : '#D1FAE5',
      };

  const timerBorderColor = isTimerRunning
    ? 'rgba(255,255,255,0.28)'
    : isDark
      ? 'rgba(52,211,153,0.48)'
      : 'rgba(16,185,129,0.38)';

  const payColors = isDark
    ? (['#059669', '#10B981'] as const)
    : (['#059669', '#10B981', '#14B8A6'] as const);

  const glazeColor =
    Platform.OS === 'ios'
      ? isDark
        ? 'rgba(15,23,42,0.42)'
        : 'rgba(255,255,255,0.52)'
      : isDark
        ? 'rgba(15,23,42,0.90)'
        : 'rgba(255,255,255,0.92)';

  return (
    <View
      pointerEvents="box-none"
      style={s.wrapper}
      onLayout={(e) => onHeightChange(Math.round(e.nativeEvent.layout.height))}
    >
      {/* Soft edge fade so scrolled content melts smoothly behind the floating dock */}
      <LinearGradient
        pointerEvents="none"
        colors={isDark ? FADE_DARK : FADE_LIGHT}
        locations={[0, 0.55, 1]}
        style={s.bottomFade}
      />

      <Animated.View
        entering={FadeInDown.duration(420).delay(80)}
        style={[s.dockPosition, { marginBottom: Math.max(bottomInset, 14) }]}
      >
        {/* Outer shadow layer (no overflow: hidden so iOS drop shadow renders cleanly) */}
        <View
          style={[
            s.capsuleShadow,
            {
              shadowOpacity: isDark ? 0.5 : 0.14,
            },
          ]}
        >
          {/* Inner frosted-glass capsule */}
          <View
            style={[
              s.capsuleGlass,
              {
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.85)',
              },
            ]}
          >
            <BlurView
              intensity={isDark ? 65 : 80}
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

            <View style={s.actionRow}>
              {/* Primary Status Action */}
              <Pressable
                onPress={onStatusPress}
                disabled={statusLoading}
                style={({ pressed }) => [
                  s.pillOuter,
                  { flex: 1.9 },
                  statusShadow,
                  pressed && { transform: [{ scale: 0.96 }], opacity: 0.92 },
                ]}
              >
                <LinearGradient
                  colors={statusColors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.pillFill, { borderColor: statusBorderColor }]}
                >
                  {status !== 2 && (
                    <LinearGradient pointerEvents="none" colors={TOP_SHEEN} style={s.topSheen} />
                  )}
                  {statusLoading ? (
                    <ActivityIndicator size="small" color={statusFg} />
                  ) : (
                    <>
                      <SymbolView name={statusIcon} size={17} tintColor={statusFg} />
                      <Text style={[s.pillText, { color: statusFg }]} numberOfLines={1}>
                        {statusActionLabel}
                      </Text>
                    </>
                  )}
                </LinearGradient>
              </Pressable>

              {/* Timer Play/Pause (only when job is active & timer enabled) */}
              {showTimer && (
                <View style={s.timerWrap}>
                  {isTimerRunning && (
                    <Animated.View pointerEvents="none" style={[s.pulseRing, pulseRingStyle]} />
                  )}
                  <Pressable
                    onPress={onToggleTimer}
                    disabled={timerLoading}
                    style={({ pressed }) => [
                      s.circleOuter,
                      timerShadow,
                      pressed && { transform: [{ scale: 0.92 }], opacity: 0.9 },
                    ]}
                  >
                    <LinearGradient
                      colors={timerColors}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[s.circleFill, { borderColor: timerBorderColor }]}
                    >
                      {isTimerRunning && (
                        <LinearGradient pointerEvents="none" colors={TOP_SHEEN} style={s.topSheen} />
                      )}
                      {timerLoading ? (
                        <ActivityIndicator
                          size="small"
                          color={isTimerRunning ? '#FFFFFF' : isDark ? '#34D399' : '#059669'}
                        />
                      ) : (
                        <SymbolView
                          name={
                            isTimerRunning
                              ? { ios: 'pause.fill', android: 'pause', web: 'pause' }
                              : { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }
                          }
                          size={17}
                          tintColor={isTimerRunning ? '#FFFFFF' : isDark ? '#34D399' : '#059669'}
                          style={!isTimerRunning ? { marginLeft: 2 } : undefined}
                        />
                      )}
                    </LinearGradient>
                  </Pressable>
                </View>
              )}

              {/* Pay Action */}
              <Pressable
                onPress={onPayPress}
                style={({ pressed }) => [
                  s.pillOuter,
                  {
                    flex: 1.15,
                    shadowColor: '#10B981',
                    shadowOffset: { width: 0, height: 5 },
                    shadowOpacity: isDark ? 0.55 : 0.38,
                    shadowRadius: 12,
                    elevation: 6,
                    backgroundColor: '#10B981',
                  },
                  pressed && { transform: [{ scale: 0.96 }], opacity: 0.92 },
                ]}
              >
                <LinearGradient
                  colors={payColors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.pillFill, { borderColor: 'rgba(255,255,255,0.24)', gap: 6 }]}
                >
                  <LinearGradient pointerEvents="none" colors={TOP_SHEEN} style={s.topSheen} />
                  <SymbolView
                    name={{ ios: 'creditcard.fill', android: 'credit_card', web: 'credit_card' }}
                    size={15}
                    tintColor="#FFFFFF"
                  />
                  <Text style={[s.pillText, { color: '#FFFFFF' }]} numberOfLines={1}>
                    Pay
                  </Text>
                </LinearGradient>
              </Pressable>
            </View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: -28,
  },
  dockPosition: {
    marginHorizontal: 16,
  },
  capsuleShadow: {
    borderRadius: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
    elevation: 14,
  },
  capsuleGlass: {
    borderRadius: 30,
    overflow: 'hidden',
    borderWidth: 1,
  },
  specularRim: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: StyleSheet.hairlineWidth,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 7,
    gap: 8,
  },
  pillOuter: {
    height: 46,
    borderRadius: 23,
  },
  pillFill: {
    flex: 1,
    borderRadius: 23,
    overflow: 'hidden',
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 7,
  },
  pillText: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  timerWrap: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: '#EF4444',
  },
  circleOuter: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  circleFill: {
    flex: 1,
    borderRadius: 23,
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '50%',
  },
});
