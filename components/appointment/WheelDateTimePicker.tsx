import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const HOURS_12 = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];
const PERIODS = ['AM', 'PM'];

/** Soft critically-damped spring for slow drag settle & gentle nudges (iOS UIPickerView feel) */
const SETTLE_SPRING = {
  damping: 22,
  stiffness: 165,
  mass: 0.9,
  overshootClamping: true,
} as const;

/** Pure worklet cubic ease-out (initial slope = 3.0) for exact velocity-matched deceleration */
function easeOutCubic(t: number): number {
  'worklet';
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

export function roundToMinuteStep(date: Date, step = 15): Date {
  const d = new Date(date.getTime());
  d.setSeconds(0, 0);
  const rounded = Math.round(d.getMinutes() / step) * step;
  d.setMinutes(rounded);
  return d;
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/** DST-safe local day arithmetic (no 23h/25h drift) */
function addLocalDays(baseDay: Date, deltaDays: number): Date {
  return new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate() + deltaDays, 0, 0, 0, 0);
}

function diffLocalDays(targetDay: Date, baseDay: Date): number {
  const utcTarget = Date.UTC(targetDay.getFullYear(), targetDay.getMonth(), targetDay.getDate());
  const utcBase = Date.UTC(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate());
  return Math.round((utcTarget - utcBase) / DAY_MS);
}

function formatDayLabel(d: Date, todayStart: Date): string {
  const diff = diffLocalDays(d, todayStart);
  if (diff === 0) return 'Today';
  const base = `${DAY_SHORT[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
  if (d.getFullYear() !== todayStart.getFullYear()) {
    return `${base} '${String(d.getFullYear()).slice(-2)}`;
  }
  return base;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

interface WheelSlotProps {
  itemIndex: number;
  label: string;
  offset: SharedValue<number>;
  itemHeight: number;
  centerTop: number;
  textColor: string;
  mutedColor: string;
}

const WheelSlot = React.memo(function WheelSlot({
  itemIndex,
  label,
  offset,
  itemHeight,
  centerTop,
  textColor,
  mutedColor,
}: WheelSlotProps) {
  const containerStyle = useAnimatedStyle(() => {
    const delta = itemIndex - offset.value;
    const absDelta = Math.abs(delta);
    const opacity = interpolate(absDelta, [0, 0.5, 1.2, 2.2, 3], [1, 0.92, 0.52, 0.24, 0], Extrapolation.CLAMP);
    const scale = interpolate(absDelta, [0, 1, 2.5], [1, 0.92, 0.84], Extrapolation.CLAMP);
    return {
      transform: [{ translateY: delta * itemHeight }, { scale }],
      opacity,
    };
  }, [itemIndex, itemHeight]);

  const labelStyle = useAnimatedStyle(() => {
    const absDelta = Math.abs(itemIndex - offset.value);
    const color = interpolateColor(absDelta, [0, 0.55], [textColor, mutedColor]);
    return { color };
  }, [itemIndex, textColor, mutedColor]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.slotWrap,
        {
          top: centerTop,
          height: itemHeight,
        },
        containerStyle,
      ]}
    >
      <Animated.Text numberOfLines={1} style={[styles.itemText, labelStyle]}>
        {label}
      </Animated.Text>
    </Animated.View>
  );
});

type WheelMode = 'infinite' | 'loop' | 'bounded';

interface WheelColumnProps {
  mode: WheelMode;
  /** Number of items for 'loop' and 'bounded' modes */
  count?: number;
  getLabel: (logicalIndex: number) => string;
  selectedValue: number;
  onSelectValue: (logicalValue: number) => void;
  itemHeight: number;
  visibleItems: number;
  flex: number;
  textColor: string;
  mutedColor: string;
  externalScrollRef?: React.RefObject<any>;
  syncKey?: string | number;
}

function WheelColumn({
  mode,
  count = 0,
  getLabel,
  selectedValue,
  onSelectValue,
  itemHeight,
  visibleItems,
  flex,
  textColor,
  mutedColor,
  externalScrollRef,
  syncKey,
}: WheelColumnProps) {
  const wheelHeight = itemHeight * visibleItems;
  const centerSlot = Math.floor(visibleItems / 2);
  const centerTop = centerSlot * itemHeight;
  const halfRender = centerSlot + 4;

  const initialPos = mode === 'bounded' ? Math.max(0, Math.min(count - 1, selectedValue)) : selectedValue;
  const offset = useSharedValue(initialPos);
  const startOffset = useSharedValue(initialPos);
  const isDragging = useSharedValue(false);
  const settled = useSharedValue(true);
  const panFinalized = useSharedValue(true);
  const tapFinalized = useSharedValue(true);
  const pendingTarget = useSharedValue<number | null>(null);
  const lastVelocityY = useSharedValue(0);
  const lastUpdateTs = useSharedValue(0);
  const prevTranslationY = useSharedValue(0);

  const [centerIndex, setCenterIndex] = useState<number>(initialPos);
  const lastCommittedValueRef = useRef<number>(selectedValue);
  const prevSyncKeyRef = useRef<string | number | undefined>(syncKey);
  const onSelectRef = useRef(onSelectValue);
  onSelectRef.current = onSelectValue;

  const updateCenter = useCallback((idx: number) => {
    setCenterIndex(idx);
  }, []);

  const commitTarget = useCallback(
    (targetPos: number) => {
      const logical =
        mode === 'loop' && count > 0
          ? mod(targetPos, count)
          : mode === 'bounded'
            ? Math.max(0, Math.min(count - 1, targetPos))
            : targetPos;

      lastCommittedValueRef.current = logical;
      onSelectRef.current(logical);
    },
    [mode, count],
  );

  // Update visible virtual window smoothly as offset crosses each item boundary,
  // and commit a pending momentum/tap target once it enters the center band.
  useAnimatedReaction(
    () => Math.round(offset.value),
    (curr, prev) => {
      if (curr !== prev) {
        runOnJS(updateCenter)(curr);
        if (pendingTarget.value !== null && curr === pendingTarget.value) {
          pendingTarget.value = null;
          runOnJS(commitTarget)(curr);
        }
      }
    },
    [offset, pendingTarget, updateCenter, commitTarget],
  );

  // Sync external prop changes (e.g. FROM <-> TO tab switch or quick-add chips)
  useEffect(() => {
    const syncKeyChanged = syncKey !== prevSyncKeyRef.current;
    prevSyncKeyRef.current = syncKey;

    if (!syncKeyChanged && selectedValue === lastCommittedValueRef.current) return;
    lastCommittedValueRef.current = selectedValue;
    pendingTarget.value = null;

    const rawPos = offset.value;
    const currentPos = Math.round(rawPos);
    if (mode === 'loop' && count > 0) {
      const currentMod = mod(currentPos, count);
      let diff = mod(selectedValue, count) - currentMod;
      if (diff > count / 2) diff -= count;
      if (diff < -count / 2) diff += count;
      const nextPos = currentPos + diff;
      if (Math.abs(nextPos - rawPos) > 0.001) {
        offset.value = withTiming(nextPos, { duration: 300, easing: easeOutCubic }, (finished) => {
          if (finished) runOnJS(updateCenter)(nextPos);
        });
      } else if (syncKeyChanged) {
        cancelAnimation(offset);
        offset.value = nextPos;
      }
    } else if (mode === 'bounded') {
      const clamped = Math.max(0, Math.min(count - 1, selectedValue));
      if (Math.abs(clamped - rawPos) > 0.001) {
        offset.value = withTiming(clamped, { duration: 260, easing: easeOutCubic }, (finished) => {
          if (finished) runOnJS(updateCenter)(clamped);
        });
      } else if (syncKeyChanged) {
        cancelAnimation(offset);
        offset.value = clamped;
      }
    } else {
      // Infinite date column: jump directly if far away, smoothly glide if nearby
      const diff = selectedValue - rawPos;
      if (Math.abs(diff) > 14) {
        cancelAnimation(offset);
        offset.value = selectedValue;
        setCenterIndex(selectedValue);
      } else if (Math.abs(diff) > 0.001) {
        offset.value = withTiming(selectedValue, { duration: 320, easing: easeOutCubic }, (finished) => {
          if (finished) runOnJS(updateCenter)(selectedValue);
        });
      } else if (syncKeyChanged) {
        cancelAnimation(offset);
        offset.value = selectedValue;
      }
    }
  }, [selectedValue, syncKey, mode, count, offset, pendingTarget, updateCenter]);

  const gesture = useMemo(() => {
    const isBounded = mode === 'bounded';
    const maxIdx = Math.max(0, count - 1);

    const animateToTarget = (rawTarget: number, velocityItemsPerSec = 0, isTap = false) => {
      'worklet';
      settled.value = true;
      let target = Math.round(rawTarget);
      if (isBounded) {
        target = Math.max(0, Math.min(maxIdx, target));
      }

      const dist = target - offset.value;
      const absD = Math.abs(dist);
      const absV = Math.abs(velocityItemsPerSec);
      const alreadyAtCenter = Math.round(offset.value) === target;

      const onAnimationFinish = (finished?: boolean) => {
        'worklet';
        if (!finished) return;
        runOnJS(updateCenter)(target);
        if (pendingTarget.value === target) {
          pendingTarget.value = null;
          runOnJS(commitTarget)(target);
        }
      };

      if (alreadyAtCenter || absD < 0.001) {
        pendingTarget.value = null;
        runOnJS(commitTarget)(target);
      } else {
        // Defer commit until target reaches the center highlight band (or animation finishes)
        // so the header never flashes a premature target if the user catches the wheel mid-spin.
        pendingTarget.value = target;
      }

      if (absD < 0.001) {
        offset.value = target;
        runOnJS(updateCenter)(target);
      } else if (isTap) {
        const tapDuration = Math.min(340, 210 + absD * 45);
        offset.value = withTiming(target, { duration: tapDuration, easing: easeOutCubic }, onAnimationFinish);
      } else if (absV >= 0.7 && dist * velocityItemsPerSec > 0 && absD > 1.05) {
        // Momentum glide: exact C1 velocity match with cubic ease-out (initial slope = 3)
        // Duration scales smoothly from ~0.45s (light flick) to ~1.35s (hard throw)
        const matchedMs = ((3 * absD) / absV) * 1000;
        const duration = Math.max(280, Math.min(1350, matchedMs));
        offset.value = withTiming(target, { duration, easing: easeOutCubic }, onAnimationFinish);
      } else {
        // Slow placement, gentle 1-step nudge, or rubber-band return: silky iOS spring
        offset.value = withSpring(
          target,
          { ...SETTLE_SPRING, velocity: velocityItemsPerSec },
          onAnimationFinish,
        );
      }
    };

    const finishDrag = (nativeVelocityY: number) => {
      'worklet';
      const now = Date.now();
      const recentlyMoved = lastUpdateTs.value > 0 && now - lastUpdateTs.value < 45;
      let rawVelY = nativeVelocityY;
      // On 120Hz iOS (and some Android touch panels), touchesEnded can drop velocityY on the
      // final lift frame; preserve the recent smoothed velocity only within a tight <45ms window.
      if (
        recentlyMoved &&
        (Math.abs(rawVelY) < 40 ||
          (rawVelY * lastVelocityY.value > 0 && Math.abs(lastVelocityY.value) > Math.abs(rawVelY)))
      ) {
        rawVelY = lastVelocityY.value;
      }

      const v = -rawVelY / itemHeight; // items per second
      const absV = Math.abs(v);

      // Out-of-bounds rubber-band release on bounded columns (AM/PM)
      if (isBounded && ((offset.value < 0 && v <= 0) || (offset.value > maxIdx && v >= 0))) {
        animateToTarget(offset.value, v * 0.25);
        return;
      }

      // Dead stop / slow careful drag -> settle gently to the nearest item
      if (absV < 0.7) {
        animateToTarget(Math.round(offset.value), v);
        return;
      }

      // Directional flick:
      // - Gentle push advances to at least the nearest item in the push direction
      // - Stronger push glides proportionally further across items with Apple-like deceleration
      const decelTimeSec = Math.min(1.3, 0.16 + 0.26 * Math.log(1 + absV));
      const maxJump = isBounded ? maxIdx + 1 : 40;
      const rawInertia = (v * decelTimeSec) / 3;
      const clampedInertia = Math.max(-maxJump, Math.min(maxJump, rawInertia));
      const projected = offset.value + clampedInertia;

      const target =
        v > 0
          ? Math.max(Math.floor(offset.value + 0.001) + 1, Math.round(projected))
          : Math.min(Math.ceil(offset.value - 0.001) - 1, Math.round(projected));

      animateToTarget(target, v);
    };

    const pan = Gesture.Pan()
      .activeOffsetY([-2, 2])
      .failOffsetX([-20, 20])
      .shouldCancelWhenOutside(false)
      .onBegin(() => {
        cancelAnimation(offset);
        pendingTarget.value = null;
        settled.value = false;
        panFinalized.value = false;
        tapFinalized.value = false;
        startOffset.value = offset.value;
        lastVelocityY.value = 0;
        lastUpdateTs.value = 0;
        prevTranslationY.value = 0;
      })
      .onStart(() => {
        isDragging.value = true;
      })
      .onUpdate((e) => {
        let next = startOffset.value - e.translationY / itemHeight;
        if (isBounded) {
          if (next < 0) next = next * 0.25;
          else if (next > maxIdx) next = maxIdx + (next - maxIdx) * 0.25;
        }
        offset.value = next;

        const now = Date.now();
        const dy = e.translationY - prevTranslationY.value;
        const dt = lastUpdateTs.value > 0 ? now - lastUpdateTs.value : 0;
        let sampleVel = e.velocityY;
        if (Math.abs(sampleVel) < 1 && dt > 0 && dt < 100 && Math.abs(dy) > 0.5) {
          sampleVel = (dy / dt) * 1000;
        }
        // Always blend velocity on regular move samples so slowing down decays cleanly to 0
        if (lastUpdateTs.value === 0 || dt >= 4 || Math.abs(dy) > 0.25 || Math.abs(sampleVel) > 20) {
          lastVelocityY.value =
            lastUpdateTs.value > 0 && dt < 80
              ? lastVelocityY.value * 0.3 + sampleVel * 0.7
              : sampleVel;
          lastUpdateTs.value = now;
        }
        prevTranslationY.value = e.translationY;
      })
      .onEnd((e) => {
        isDragging.value = false;
        finishDrag(e.velocityY);
      })
      .onFinalize((e, success) => {
        if (!success && isDragging.value) {
          isDragging.value = false;
          finishDrag(e.velocityY);
        } else if (
          !success &&
          !settled.value &&
          tapFinalized.value &&
          Math.abs(offset.value - Math.round(offset.value)) > 0.001
        ) {
          // Both pan and tap failed (e.g. long-hold or horizontal swipe after stopping a spin)
          animateToTarget(Math.round(offset.value), 0);
        }
        panFinalized.value = true;
      });

    if (externalScrollRef) {
      pan.blocksExternalGesture(externalScrollRef);
    }

    const tap = Gesture.Tap()
      .maxDistance(6)
      .onBegin(() => {
        tapFinalized.value = false;
      })
      .onEnd((e, success) => {
        if (!success) return;
        const tappedSlot = Math.floor(e.y / itemHeight);
        const delta = tappedSlot - centerSlot;
        const base = Math.round(offset.value);
        if (delta === 0 && Math.abs(offset.value - base) < 0.001) {
          settled.value = true;
          return;
        }
        animateToTarget(base + delta, 0, true);
      })
      .onFinalize((_, success) => {
        tapFinalized.value = true;
        if (
          !success &&
          !settled.value &&
          panFinalized.value &&
          Math.abs(offset.value - Math.round(offset.value)) > 0.001
        ) {
          animateToTarget(Math.round(offset.value), 0);
        }
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    mode,
    count,
    itemHeight,
    centerSlot,
    offset,
    startOffset,
    isDragging,
    settled,
    panFinalized,
    tapFinalized,
    pendingTarget,
    lastVelocityY,
    lastUpdateTs,
    prevTranslationY,
    commitTarget,
    updateCenter,
    externalScrollRef,
  ]);

  const renderedIndices = useMemo(() => {
    const indices: number[] = [];
    for (let d = -halfRender; d <= halfRender; d++) {
      const idx = centerIndex + d;
      if (mode === 'bounded' && (idx < 0 || idx >= count)) continue;
      indices.push(idx);
    }
    return indices;
  }, [centerIndex, halfRender, mode, count]);

  return (
    <GestureDetector gesture={gesture}>
      <View style={[styles.column, { flex, height: wheelHeight }]}>
        {renderedIndices.map((idx) => {
          const logical = mode === 'loop' && count > 0 ? mod(idx, count) : idx;
          return (
            <WheelSlot
              key={idx}
              itemIndex={idx}
              label={getLabel(logical)}
              offset={offset}
              itemHeight={itemHeight}
              centerTop={centerTop}
              textColor={textColor}
              mutedColor={mutedColor}
            />
          );
        })}
      </View>
    </GestureDetector>
  );
}

export interface WheelDateTimePickerProps {
  value: Date;
  onChange: (date: Date) => void;
  isDark: boolean;
  minuteStep?: number;
  itemHeight?: number;
  visibleItems?: number;
  accentColor?: string;
  /** Optional ref to an ancestor RNGH ScrollView so fast vertical flicks never get stolen by scrolling */
  externalScrollRef?: React.RefObject<any>;
  /** Optional scope key (e.g. 'from' | 'to' tab) — changing it cancels any in-flight spin and re-syncs */
  syncKey?: string | number;
}

/**
 * Cross-platform Reanimated wheel date/time picker:
 * - Date column: dynamically infinite in both directions (past & future)
 * - Hour column: cyclic infinite loop (12, 1..11)
 * - Minute column: cyclic infinite loop (00, 15, 30, 45 by default)
 * - AM/PM column: bounded (AM / PM)
 * - Always snaps cleanly to the nearest item on release or tap.
 */
export default function WheelDateTimePicker({
  value,
  onChange,
  isDark,
  minuteStep = 15,
  itemHeight = 42,
  visibleItems = 5,
  accentColor = '#077afe',
  externalScrollRef,
  syncKey,
}: WheelDateTimePickerProps) {
  const safeValue = useMemo(() => {
    const d = value instanceof Date && !isNaN(value.getTime()) ? value : new Date();
    return roundToMinuteStep(d, minuteStep);
  }, [value, minuteStep]);

  const todayStart = useMemo(() => startOfLocalDay(new Date()), []);

  const minutesList = useMemo(() => {
    const arr: number[] = [];
    for (let m = 0; m < 60; m += minuteStep) arr.push(m);
    return arr;
  }, [minuteStep]);

  const minuteLabels = useMemo(
    () => minutesList.map((m) => String(m).padStart(2, '0')),
    [minutesList],
  );

  const selectedDayOffset = diffLocalDays(startOfLocalDay(safeValue), todayStart);
  const selectedHourIndex = safeValue.getHours() % 12;
  const selectedPeriodIndex = safeValue.getHours() >= 12 ? 1 : 0;
  const selectedMinuteIndex = useMemo(() => {
    const m = safeValue.getMinutes();
    const idx = minutesList.indexOf(m);
    if (idx >= 0) return idx;
    return mod(Math.round(m / minuteStep), minutesList.length);
  }, [safeValue, minutesList, minuteStep]);

  const latestRef = useRef({
    dayOffset: selectedDayOffset,
    hourIndex: selectedHourIndex,
    minuteIndex: selectedMinuteIndex,
    periodIndex: selectedPeriodIndex,
  });
  latestRef.current = {
    dayOffset: selectedDayOffset,
    hourIndex: selectedHourIndex,
    minuteIndex: selectedMinuteIndex,
    periodIndex: selectedPeriodIndex,
  };

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const emit = useCallback(
    (patch: Partial<typeof latestRef.current>) => {
      const next = { ...latestRef.current, ...patch };
      latestRef.current = next;
      const baseDay = addLocalDays(todayStart, next.dayOffset);
      const hour24 = (next.periodIndex === 1 ? 12 : 0) + mod(next.hourIndex, 12);
      const minute = minutesList[mod(next.minuteIndex, minutesList.length)] ?? 0;
      const nextDate = new Date(
        baseDay.getFullYear(),
        baseDay.getMonth(),
        baseDay.getDate(),
        hour24,
        minute,
        0,
        0,
      );
      onChangeRef.current(nextDate);
    },
    [todayStart, minutesList],
  );

  const getDayLabel = useCallback(
    (dayOffset: number) => formatDayLabel(addLocalDays(todayStart, dayOffset), todayStart),
    [todayStart],
  );
  const getHourLabel = useCallback((idx: number) => HOURS_12[idx] ?? '12', []);
  const getMinuteLabel = useCallback((idx: number) => minuteLabels[idx] ?? '00', [minuteLabels]);
  const getPeriodLabel = useCallback((idx: number) => PERIODS[idx] ?? 'AM', []);

  const textColor = isDark ? '#F8FAFC' : '#0F172A';
  const mutedColor = isDark ? '#94A3B8' : '#64748B';
  const bandBg = isDark ? 'rgba(7, 122, 254, 0.14)' : 'rgba(7, 122, 254, 0.07)';
  const wheelHeight = itemHeight * visibleItems;
  const bandTop = Math.floor(visibleItems / 2) * itemHeight;

  return (
    <View style={[styles.container, { height: wheelHeight }]}>
      <View
        pointerEvents="none"
        style={[
          styles.selectionBand,
          {
            top: bandTop,
            height: itemHeight,
            borderTopColor: accentColor,
            borderBottomColor: accentColor,
            backgroundColor: bandBg,
          },
        ]}
      />
      <WheelColumn
        mode="infinite"
        getLabel={getDayLabel}
        selectedValue={selectedDayOffset}
        onSelectValue={(dayOffset) => emit({ dayOffset })}
        itemHeight={itemHeight}
        visibleItems={visibleItems}
        flex={2.1}
        textColor={textColor}
        mutedColor={mutedColor}
        externalScrollRef={externalScrollRef}
        syncKey={syncKey}
      />
      <WheelColumn
        mode="loop"
        count={HOURS_12.length}
        getLabel={getHourLabel}
        selectedValue={selectedHourIndex}
        onSelectValue={(hourIndex) => emit({ hourIndex })}
        itemHeight={itemHeight}
        visibleItems={visibleItems}
        flex={0.85}
        textColor={textColor}
        mutedColor={mutedColor}
        externalScrollRef={externalScrollRef}
        syncKey={syncKey}
      />
      <WheelColumn
        mode="loop"
        count={minuteLabels.length}
        getLabel={getMinuteLabel}
        selectedValue={selectedMinuteIndex}
        onSelectValue={(minuteIndex) => emit({ minuteIndex })}
        itemHeight={itemHeight}
        visibleItems={visibleItems}
        flex={0.85}
        textColor={textColor}
        mutedColor={mutedColor}
        externalScrollRef={externalScrollRef}
        syncKey={syncKey}
      />
      <WheelColumn
        mode="bounded"
        count={PERIODS.length}
        getLabel={getPeriodLabel}
        selectedValue={selectedPeriodIndex}
        onSelectValue={(periodIndex) => emit({ periodIndex })}
        itemHeight={itemHeight}
        visibleItems={visibleItems}
        flex={0.95}
        textColor={textColor}
        mutedColor={mutedColor}
        externalScrollRef={externalScrollRef}
        syncKey={syncKey}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    width: '100%',
    paddingHorizontal: 4,
    overflow: 'hidden',
  },
  column: {
    position: 'relative',
    overflow: 'hidden',
  },
  selectionBand: {
    position: 'absolute',
    left: 4,
    right: 4,
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    borderRadius: 8,
  },
  slotWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  itemText: {
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
});
