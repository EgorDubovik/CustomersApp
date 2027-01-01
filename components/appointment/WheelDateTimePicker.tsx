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
} from 'react-native-reanimated';

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const HOURS_12 = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];
const PERIODS = ['AM', 'PM'];

const SNAP_SPRING = {
  damping: 26,
  stiffness: 280,
  mass: 0.7,
  overshootClamping: true,
} as const;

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
}: WheelColumnProps) {
  const wheelHeight = itemHeight * visibleItems;
  const centerSlot = Math.floor(visibleItems / 2);
  const centerTop = centerSlot * itemHeight;
  const halfRender = centerSlot + 2;

  const initialPos = mode === 'bounded' ? Math.max(0, Math.min(count - 1, selectedValue)) : selectedValue;
  const offset = useSharedValue(initialPos);
  const startOffset = useSharedValue(initialPos);
  const isDragging = useSharedValue(false);

  const [centerIndex, setCenterIndex] = useState<number>(initialPos);
  const lastCommittedValueRef = useRef<number>(selectedValue);
  const onSelectRef = useRef(onSelectValue);
  onSelectRef.current = onSelectValue;

  const updateCenter = useCallback((idx: number) => {
    setCenterIndex(idx);
  }, []);

  // Update visible virtual window only when crossing an item boundary
  useAnimatedReaction(
    () => Math.round(offset.value),
    (curr, prev) => {
      if (curr !== prev) {
        runOnJS(updateCenter)(curr);
      }
    },
    [offset, updateCenter],
  );

  // Sync external prop changes (e.g. FROM <-> TO tab switch or quick-add chips)
  useEffect(() => {
    if (selectedValue === lastCommittedValueRef.current) return;
    lastCommittedValueRef.current = selectedValue;

    const currentPos = Math.round(offset.value);
    if (mode === 'loop' && count > 0) {
      const currentMod = mod(currentPos, count);
      let diff = mod(selectedValue, count) - currentMod;
      if (diff > count / 2) diff -= count;
      if (diff < -count / 2) diff += count;
      if (diff !== 0) {
        const nextPos = currentPos + diff;
        offset.value = withSpring(nextPos, SNAP_SPRING);
        setCenterIndex(nextPos);
      }
    } else if (mode === 'bounded') {
      const clamped = Math.max(0, Math.min(count - 1, selectedValue));
      if (clamped !== currentPos) {
        offset.value = withSpring(clamped, SNAP_SPRING);
        setCenterIndex(clamped);
      }
    } else {
      // Infinite date column: jump directly if far away, spring if nearby
      const diff = selectedValue - currentPos;
      if (Math.abs(diff) > 14) {
        cancelAnimation(offset);
        offset.value = selectedValue;
        setCenterIndex(selectedValue);
      } else if (diff !== 0) {
        offset.value = withSpring(selectedValue, SNAP_SPRING);
        setCenterIndex(selectedValue);
      }
    }
  }, [selectedValue, mode, count, offset]);

  const commitTarget = useCallback(
    (targetPos: number) => {
      const logical =
        mode === 'loop' && count > 0
          ? mod(targetPos, count)
          : mode === 'bounded'
            ? Math.max(0, Math.min(count - 1, targetPos))
            : targetPos;

      setCenterIndex(targetPos);
      lastCommittedValueRef.current = logical;
      onSelectRef.current(logical);
    },
    [mode, count],
  );

  const gesture = useMemo(() => {
    const isBounded = mode === 'bounded';
    const maxIdx = Math.max(0, count - 1);

    const snapToNearest = (targetFloat: number) => {
      'worklet';
      let target = Math.round(targetFloat);
      if (isBounded) {
        target = Math.max(0, Math.min(maxIdx, target));
      }
      offset.value = withSpring(target, SNAP_SPRING);
      runOnJS(commitTarget)(target);
    };

    const pan = Gesture.Pan()
      .activeOffsetY([-4, 4])
      .failOffsetX([-20, 20])
      .onBegin(() => {
        cancelAnimation(offset);
        startOffset.value = offset.value;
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
      })
      .onEnd((e) => {
        isDragging.value = false;
        const velocityItemsPerSec = -e.velocityY / itemHeight;
        // Slow drag snaps cleanly to the nearest item; fast flick glides then snaps
        const inertia = Math.abs(velocityItemsPerSec) < 2.2 ? 0 : velocityItemsPerSec * 0.16;
        const maxJump = isBounded ? maxIdx + 1 : 20;
        const clampedInertia = Math.max(-maxJump, Math.min(maxJump, inertia));
        snapToNearest(offset.value + clampedInertia);
      })
      .onFinalize((_, success) => {
        if (!success && isDragging.value) {
          isDragging.value = false;
          snapToNearest(offset.value);
        }
      });

    const tap = Gesture.Tap()
      .maxDistance(6)
      .onEnd((e, success) => {
        if (!success) return;
        const tappedSlot = Math.floor(e.y / itemHeight);
        const delta = tappedSlot - centerSlot;
        const base = Math.round(offset.value);
        if (delta === 0 && Math.abs(offset.value - base) < 0.001) return;
        snapToNearest(base + delta);
      })
      .onFinalize((_, success) => {
        if (!success && !isDragging.value && Math.abs(offset.value - Math.round(offset.value)) > 0.001) {
          snapToNearest(offset.value);
        }
      });

    return Gesture.Exclusive(pan, tap);
  }, [mode, count, itemHeight, centerSlot, offset, startOffset, isDragging, commitTarget]);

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
