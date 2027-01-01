import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import WheelDateTimePicker from './WheelDateTimePicker';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatTabDay(d: Date): string {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const base = `${MONTHS_SHORT[d.getMonth()]} ${day}`;
  const currentYear = new Date().getFullYear();
  if (d.getFullYear() !== currentYear) {
    return `${base} '${String(d.getFullYear()).slice(-2)}`;
  }
  return base;
}

function formatTabTime(d: Date): string {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '—';
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours12}:${minutes} ${period}`;
}

function formatDuration(from: Date, to: Date): string {
  const diffMs = to.getTime() - from.getTime();
  if (isNaN(diffMs) || diffMs <= 0) return 'Invalid';
  const totalMin = Math.round(diffMs / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.join(' ') || '0m';
}

export interface DateTimeRangePickerProps {
  timeFrom: Date;
  timeTo: Date;
  onChangeFrom: (date: Date) => void;
  onChangeTo: (date: Date) => void;
  isDark: boolean;
  /** Controlled active tab; omit to manage tab state internally */
  activeTab?: 'from' | 'to';
  onActiveTabChange?: (tab: 'from' | 'to') => void;
  /** Step in minutes for the wheel (default 15) */
  minuteStep?: number;
  /** Visible rows in the wheel (default 5) */
  visibleItems?: number;
  /** Highlight accent color */
  accentColor?: string;
  /** Ref to an ancestor RNGH ScrollView so fast vertical flicks aren't stolen */
  externalScrollRef?: React.RefObject<any>;
  /** Read-only mode: shows FROM / TO summary tabs and hides the wheel */
  disabled?: boolean;
  /** Optional "Reset lock (+2h)" pill shown on TO tab when TO was edited manually */
  showResetLock?: boolean;
  onResetLock?: () => void;
  resetLockLabel?: string;
}

/**
 * Unified Start | End (FROM | TO) date & time range picker backed by our custom
 * infinite/cyclic WheelDateTimePicker. Used across Create Appointment, Copy Appointment,
 * Reschedule (Edit Time), and Time Off modals for a consistent design.
 */
export default function DateTimeRangePicker({
  timeFrom,
  timeTo,
  onChangeFrom,
  onChangeTo,
  isDark,
  activeTab: controlledTab,
  onActiveTabChange,
  minuteStep = 15,
  visibleItems = 5,
  accentColor,
  externalScrollRef,
  disabled = false,
  showResetLock = false,
  onResetLock,
  resetLockLabel = 'Reset lock (+2h)',
}: DateTimeRangePickerProps) {
  const [internalTab, setInternalTab] = useState<'from' | 'to'>('from');
  const activeTab = controlledTab ?? internalTab;

  const setTab = (next: 'from' | 'to') => {
    if (disabled) return;
    if (controlledTab === undefined) setInternalTab(next);
    onActiveTabChange?.(next);
  };

  const primary = accentColor ?? (isDark ? '#818CF8' : '#6366F1');
  const colors = isDark
    ? {
        text: '#F8FAFC',
        textMuted: '#94A3B8',
        textSubtle: '#64748B',
        divider: 'rgba(255,255,255,0.08)',
        activeTint: primary + '1A',
        danger: '#F87171',
        dangerTint: 'rgba(248,113,113,0.14)',
        pillBg: 'rgba(255,255,255,0.07)',
      }
    : {
        text: '#0F172A',
        textMuted: '#64748B',
        textSubtle: '#94A3B8',
        divider: 'rgba(15,23,42,0.08)',
        activeTint: primary + '12',
        danger: '#EF4444',
        dangerTint: 'rgba(239,68,68,0.10)',
        pillBg: 'rgba(15,23,42,0.05)',
      };

  const isInvalidRange = timeTo.getTime() <= timeFrom.getTime();
  const activeDate = activeTab === 'from' ? timeFrom : timeTo;
  const durationLabel = useMemo(() => formatDuration(timeFrom, timeTo), [timeFrom, timeTo]);

  // Avoid rolling 23:59 (e.g. full-day Time Off preset end) onto 00:00 of the next day in the 15-min wheel
  const wheelValue = useMemo(() => {
    if (activeDate instanceof Date && !isNaN(activeDate.getTime()) && activeDate.getHours() === 23 && activeDate.getMinutes() > 45) {
      const clamped = new Date(activeDate.getTime());
      clamped.setMinutes(45, 0, 0);
      return clamped;
    }
    return activeDate;
  }, [activeDate]);

  return (
    <View>
      {/* Modern Start → End range header */}
      <View style={styles.rangeRow}>
        {(['from', 'to'] as const).map((which, idx) => {
          const active = !disabled && activeTab === which;
          const d = which === 'from' ? timeFrom : timeTo;
          const showDanger = which === 'to' && isInvalidRange;

          return (
            <React.Fragment key={which}>
              <Pressable
                disabled={disabled}
                onPress={() => setTab(which)}
                style={[
                  styles.endpoint,
                  active && {
                    backgroundColor: showDanger ? colors.dangerTint : colors.activeTint,
                    borderColor: showDanger ? colors.danger + '66' : primary + '55',
                  },
                  !active && {
                    borderColor: 'transparent',
                  },
                ]}
              >
                <View style={styles.endpointHeader}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: showDanger
                          ? colors.danger
                          : active
                            ? primary
                            : colors.textSubtle,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.endpointLabel,
                      {
                        color: showDanger
                          ? colors.danger
                          : active
                            ? primary
                            : colors.textMuted,
                      },
                    ]}
                  >
                    {which === 'from' ? 'Start' : 'End'}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.endpointTime,
                    { color: showDanger ? colors.danger : active ? colors.text : colors.textMuted },
                  ]}
                  numberOfLines={1}
                >
                  {formatTabTime(d)}
                </Text>
                <Text
                  style={[
                    styles.endpointDate,
                    { color: showDanger ? colors.danger + 'CC' : colors.textMuted },
                  ]}
                  numberOfLines={1}
                >
                  {formatTabDay(d)}
                </Text>

                {active && (
                  <View
                    style={[
                      styles.activeBar,
                      { backgroundColor: showDanger ? colors.danger : primary },
                    ]}
                  />
                )}
              </Pressable>

              {idx === 0 && (
                <View style={styles.connector}>
                  <SymbolView
                    name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }}
                    size={13}
                    tintColor={isInvalidRange ? colors.danger : colors.textSubtle}
                  />
                </View>
              )}
            </React.Fragment>
          );
        })}
      </View>

      {/* Compact meta row: duration + optional reset lock */}
      <View style={[styles.metaRow, !disabled && { borderBottomColor: colors.divider, borderBottomWidth: StyleSheet.hairlineWidth }]}>
        <View
          style={[
            styles.durationPill,
            { backgroundColor: isInvalidRange ? colors.dangerTint : colors.pillBg },
          ]}
        >
          <SymbolView
            name={{ ios: 'clock', android: 'schedule', web: 'schedule' }}
            size={11}
            tintColor={isInvalidRange ? colors.danger : colors.textMuted}
          />
          <Text
            style={[
              styles.durationText,
              { color: isInvalidRange ? colors.danger : colors.textMuted },
            ]}
          >
            {isInvalidRange ? 'End must be after start' : durationLabel}
          </Text>
        </View>

        {!disabled && showResetLock && activeTab === 'to' && onResetLock && (
          <Pressable
            onPress={onResetLock}
            hitSlop={8}
            style={({ pressed }) => [
              styles.resetBtn,
              { backgroundColor: colors.activeTint },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Text style={[styles.resetText, { color: primary }]}>{resetLockLabel}</Text>
          </Pressable>
        )}
      </View>

      {/* Transparent wheel picker — sits directly on the card/modal surface */}
      {!disabled && (
        <View style={styles.wheelWrap}>
          <WheelDateTimePicker
            value={wheelValue}
            onChange={(picked) => {
              if (activeTab === 'from') onChangeFrom(picked);
              else onChangeTo(picked);
            }}
            isDark={isDark}
            minuteStep={minuteStep}
            visibleItems={visibleItems}
            accentColor={primary}
            externalScrollRef={externalScrollRef}
            syncKey={activeTab}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  endpoint: {
    flex: 1,
    alignItems: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  endpointHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  endpointLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  endpointTime: {
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.3,
    lineHeight: 23,
  },
  endpointDate: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  activeBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 0,
    height: 2.5,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  connector: {
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingBottom: 10,
    minHeight: 34,
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  durationText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  resetBtn: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  resetText: {
    fontSize: 11,
    fontWeight: '700',
  },
  wheelWrap: {
    marginTop: 6,
  },
});
