import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { CHART_PRIMARY, formatCompactCurrency, formatCurrency } from './types';

interface BarChartCardProps {
  title: string;
  subtitle?: string;
  values: number[];
  labels: string[];
  isDark: boolean;
  accentColor?: string;
  scrollable?: boolean;
  minBarSlotWidth?: number;
  highlightLast?: boolean;
}

const CHART_HEIGHT = 172;
const TOP_PAD = 14;
const BOTTOM_PAD = 28;
const Y_AXIS_WIDTH = 44;
const RIGHT_PAD = 10;

export function BarChartCard({
  title,
  subtitle,
  values,
  labels,
  isDark,
  accentColor = CHART_PRIMARY,
  scrollable = false,
  minBarSlotWidth = 42,
  highlightLast = false,
}: BarChartCardProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  const cardBg = isDark ? '#18181b' : '#ffffff';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const textColor = isDark ? '#f8fafc' : '#0f172a';
  const mutedColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? '#27272a' : '#e2e8f0';
  const inactiveBarColor = isDark ? 'rgba(59, 111, 209, 0.35)' : 'rgba(59, 111, 209, 0.28)';

  const safeValues = values.length > 0 ? values.map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0)) : [];
  const maxVal = useMemo(() => {
    const raw = Math.max(0, ...safeValues);
    if (raw <= 0) return 100;
    const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    const normalized = raw / magnitude;
    const nice =
      normalized <= 1
        ? 1
        : normalized <= 1.2
          ? 1.2
          : normalized <= 1.5
            ? 1.5
            : normalized <= 2
              ? 2
              : normalized <= 3
                ? 3
                : normalized <= 4
                  ? 4
                  : normalized <= 5
                    ? 5
                    : normalized <= 6
                      ? 6
                      : normalized <= 8
                        ? 8
                        : 10;
    return nice * magnitude;
  }, [safeValues]);

  const total = useMemo(() => safeValues.reduce((sum, v) => sum + v, 0), [safeValues]);

  useEffect(() => {
    if (selectedIdx !== null && selectedIdx >= safeValues.length) {
      setSelectedIdx(null);
    }
  }, [safeValues.length, selectedIdx]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - containerWidth) > 1) {
      setContainerWidth(w);
    }
  };

  const innerAvailable = Math.max(0, containerWidth - 28 - Y_AXIS_WIDTH);
  const plotHeight = CHART_HEIGHT - TOP_PAD - BOTTOM_PAD;
  const count = Math.max(safeValues.length, 1);
  const neededPlotWidth = scrollable ? Math.max(innerAvailable, count * minBarSlotWidth) : innerAvailable;
  const plotWidth = Math.max(neededPlotWidth, 120);
  const svgWidth = plotWidth + RIGHT_PAD;
  const slotWidth = plotWidth / count;
  const barWidth = Math.min(Math.max(slotWidth * 0.56, 12), 28);

  const ticks = [0, 0.5, 1].map((t) => ({
    ratio: t,
    value: maxVal * t,
    y: TOP_PAD + plotHeight * (1 - t),
  }));

  const selectedValue = selectedIdx !== null ? safeValues[selectedIdx] ?? 0 : null;
  const selectedLabel = selectedIdx !== null ? labels[selectedIdx] ?? '' : null;

  const chartSvg = (
    <Svg width={svgWidth} height={CHART_HEIGHT}>
      {ticks.map((tick) => (
        <Line
          key={tick.ratio}
          x1={0}
          x2={plotWidth}
          y1={tick.y}
          y2={tick.y}
          stroke={gridColor}
          strokeWidth={1}
          strokeDasharray={tick.ratio === 0 ? undefined : '3,4'}
        />
      ))}

      {safeValues.map((val, idx) => {
        const barHeight = val > 0 ? Math.max((val / maxVal) * plotHeight, 4) : 2;
        const x = idx * slotWidth + (slotWidth - barWidth) / 2;
        const y = TOP_PAD + plotHeight - barHeight;
        const isSelected = selectedIdx === idx;
        const isLatest = highlightLast && idx === safeValues.length - 1;
        const fill =
          val === 0
            ? gridColor
            : selectedIdx !== null
              ? isSelected
                ? accentColor
                : inactiveBarColor
              : isLatest
                ? '#1F9D6B'
                : accentColor;

        return (
          <React.Fragment key={`${labels[idx] || idx}-${idx}`}>
            {/* Invisible full-column tap target so zero-value bars are easy to tap too */}
            <Rect
              x={idx * slotWidth}
              y={TOP_PAD}
              width={slotWidth}
              height={plotHeight + BOTTOM_PAD}
              fill="transparent"
              onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
            />
            <Rect
              x={x}
              y={y}
              width={barWidth}
              height={barHeight}
              rx={val > 0 ? 5 : 1}
              ry={val > 0 ? 5 : 1}
              fill={fill}
              onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
            />
            <SvgText
              x={idx * slotWidth + slotWidth / 2}
              y={CHART_HEIGHT - 8}
              fontSize={10}
              fontWeight={isSelected || isLatest ? '700' : '500'}
              fill={isSelected ? textColor : mutedColor}
              textAnchor="middle"
            >
              {labels[idx] ?? ''}
            </SvgText>
          </React.Fragment>
        );
      })}
    </Svg>
  );

  return (
    <View onLayout={onLayout} style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: textColor }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: mutedColor }]}>{subtitle}</Text> : null}
        </View>
        <View style={styles.headerRight}>
          {selectedValue !== null ? (
            <View style={[styles.pill, { backgroundColor: isDark ? 'rgba(59,111,209,0.22)' : 'rgba(59,111,209,0.1)' }]}>
              <Text style={[styles.pillLabel, { color: mutedColor }]}>{selectedLabel}: </Text>
              <Text style={[styles.pillValue, { color: textColor }]}>{formatCurrency(selectedValue)}</Text>
            </View>
          ) : (
            <Text style={[styles.totalValue, { color: mutedColor }]}>
              {formatCurrency(total)}
            </Text>
          )}
        </View>
      </View>

      {safeValues.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Text style={{ color: mutedColor, fontSize: 13 }}>No data yet</Text>
        </View>
      ) : (
        <View style={styles.chartRow}>
          <Svg width={Y_AXIS_WIDTH} height={CHART_HEIGHT}>
            {ticks.map((tick) => (
              <SvgText
                key={tick.ratio}
                x={Y_AXIS_WIDTH - 6}
                y={tick.y + 3.5}
                fontSize={10}
                fill={mutedColor}
                textAnchor="end"
              >
                {formatCompactCurrency(tick.value)}
              </SvgText>
            ))}
          </Svg>

          {scrollable ? (
            <ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingRight: 4 }}
              onContentSizeChange={() => {
                if (highlightLast) scrollRef.current?.scrollToEnd({ animated: false });
              }}
            >
              {chartSvg}
            </ScrollView>
          ) : (
            <View style={{ flex: 1, overflow: 'hidden' }}>{chartSvg}</View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  totalValue: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pillLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  pillValue: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  emptyWrap: {
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
