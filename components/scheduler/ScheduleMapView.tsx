import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { SymbolView } from 'expo-symbols';
import Svg, { Polyline } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeInDown,
  FadeOutDown,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { MAPBOX_TOKEN } from '@/constants/Config';
import { useColorScheme } from '@/components/useColorScheme';
import { formatDate } from './utils/TimeHelper';
import { parseLocalDateTime } from './utils/weeks';
import {
  LngLat,
  MapAppointment,
  RouteGeometry,
  StopBadge,
  appointmentAddressText,
  appointmentLngLat,
  buildTechRoutes,
  fetchRoute,
  fitBoundsCamera,
  formatDuration,
  formatMiles,
  latToWorldY,
  lngToWorldX,
  textColorOn,
  worldXToLng,
  worldYToLat,
} from './utils/scheduleRoutes';

interface ScheduleMapViewProps {
  appointments: MapAppointment[];
  selectedDate: Date;
  onChangeDate: (next: Date) => void;
  onOpenAppointment: (id: number | string) => void;
}

const DEFAULT_CAMERA = { centerLng: -96.7471829, centerLat: 33.113929, zoom: 11 };

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dayHeaderLabel(d: Date): string {
  const now = new Date();
  if (isSameDay(d, now)) return `Today · ${formatDate(d, 'MMM D')}`;
  return formatDate(d, 'DDD, MMM D');
}

export default function ScheduleMapView({
  appointments,
  selectedDate,
  onChangeDate,
  onOpenAppointment,
}: ScheduleMapViewProps) {
  const isDark = useColorScheme() === 'dark';

  // Active appointments for the selected day that have valid coordinates (same filter as web Schedule.tsx)
  const dayAppointments = useMemo(() => {
    return appointments
      .filter((app) => {
        if (app.status === 2) return false; // Hide finished appointments
        const start = parseLocalDateTime(app.start);
        if (!isSameDay(start, selectedDate)) return false;
        return appointmentLngLat(app) !== null;
      })
      .sort((a, b) => parseLocalDateTime(a.start).getTime() - parseLocalDateTime(b.start).getTime());
  }, [appointments, selectedDate]);

  const techRoutes = useMemo(() => buildTechRoutes(dayAppointments), [dayAppointments]);

  const badgesByApp = useMemo(() => {
    const map = new Map<string, StopBadge[]>();
    techRoutes.forEach((r) => {
      r.stops.forEach((s) => {
        const key = String(s.app.id);
        const list = map.get(key) || [];
        list.push({ techId: r.techId, name: r.name, color: r.color, number: s.number });
        map.set(key, list);
      });
    });
    return map;
  }, [techRoutes]);

  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState(DEFAULT_CAMERA);
  const [routeGeoms, setRouteGeoms] = useState<Record<number, RouteGeometry>>({});
  const [routesLoading, setRoutesLoading] = useState(false);
  const [focusedTech, setFocusedTech] = useState<number | null>(null);
  const [selectedApp, setSelectedApp] = useState<MapAppointment | null>(null);

  // Keep selectedApp in sync or clear if day changed
  useEffect(() => {
    setSelectedApp(null);
    setFocusedTech(null);
  }, [selectedDate]);

  // Fetch Mapbox driving routes for each technician with 2+ stops
  const routesKey = useMemo(
    () =>
      techRoutes
        .map((r) => `${r.techId}:${r.stops.map((s) => s.lngLat.join(',')).join(';')}`)
        .join('|'),
    [techRoutes],
  );

  useEffect(() => {
    let cancelled = false;
    const multiStop = techRoutes.filter((r) => r.stops.length >= 2);
    if (multiStop.length === 0) {
      setRouteGeoms({});
      setRoutesLoading(false);
      return;
    }

    setRoutesLoading(true);
    Promise.all(
      multiStop.map(async (r) => {
        const geom = await fetchRoute(r.stops.map((s) => s.lngLat));
        return [r.techId, geom] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<number, RouteGeometry> = {};
        entries.forEach(([techId, geom]) => {
          next[techId] = geom;
        });
        setRouteGeoms(next);
      })
      .finally(() => {
        if (!cancelled) setRoutesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routesKey]);

  // Fit bounds helper
  const fitAllStops = useCallback(
    (techFilter: number | null = focusedTech) => {
      if (!viewport.width || !viewport.height) return;
      const pts: LngLat[] = [];
      dayAppointments.forEach((app) => {
        if (techFilter !== null) {
          const hasTech = (app.techs || []).some((t) => t.id === techFilter);
          if (!hasTech) return;
        }
        const ll = appointmentLngLat(app);
        if (ll) pts.push(ll);
      });
      if (pts.length === 0) return;
      setCamera(fitBoundsCamera(pts, viewport.width, viewport.height, 84));
    },
    [dayAppointments, viewport.width, viewport.height, focusedTech],
  );

  // Auto-fit when viewport is first measured or day's stops change
  const lastFitKeyRef = useRef('');
  useEffect(() => {
    if (!viewport.width || !viewport.height) return;
    const key = `${selectedDate.toDateString()}|${dayAppointments.map((a) => a.id).join(',')}`;
    if (key === lastFitKeyRef.current) return;
    lastFitKeyRef.current = key;
    fitAllStops(null);
  }, [viewport.width, viewport.height, selectedDate, dayAppointments, fitAllStops]);

  // ─── Pan & Pinch Gestures ──────────────────────────────────────────────────
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  const commitPan = useCallback((tx: number, ty: number) => {
    const cam = cameraRef.current;
    const cx = lngToWorldX(cam.centerLng, cam.zoom) - tx;
    const cy = latToWorldY(cam.centerLat, cam.zoom) - ty;
    setCamera({
      centerLng: worldXToLng(cx, cam.zoom),
      centerLat: worldYToLat(cy, cam.zoom),
      zoom: cam.zoom,
    });
    dragX.value = 0;
    dragY.value = 0;
  }, [dragX, dragY]);

  const commitPinch = useCallback((scale: number) => {
    const cam = cameraRef.current;
    const nextZoom = Math.max(4, Math.min(17, cam.zoom + Math.log2(scale)));
    setCamera({ ...cam, zoom: nextZoom });
    pinchScale.value = 1;
  }, [pinchScale]);

  const clearSelection = useCallback(() => {
    setSelectedApp(null);
  }, []);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(4)
        .onUpdate((e) => {
          dragX.value = e.translationX;
          dragY.value = e.translationY;
        })
        .onEnd((e) => {
          runOnJS(commitPan)(e.translationX, e.translationY);
        }),
    [commitPan, dragX, dragY],
  );

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onUpdate((e) => {
          pinchScale.value = Math.max(0.4, Math.min(3.5, e.scale));
        })
        .onEnd(() => {
          runOnJS(commitPinch)(pinchScale.value);
        }),
    [commitPinch, pinchScale],
  );

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(250)
        .onEnd(() => {
          runOnJS(clearSelection)();
        }),
    [clearSelection],
  );

  const mapGesture = useMemo(
    () => Gesture.Simultaneous(panGesture, pinchGesture, tapGesture),
    [panGesture, pinchGesture, tapGesture],
  );

  const canvasAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: dragX.value },
      { translateY: dragY.value },
      { scale: pinchScale.value },
    ],
  }));

  // ─── Projection & Visible Mapbox Tiles ─────────────────────────────────────
  const tileZoom = Math.max(2, Math.min(17, Math.floor(camera.zoom)));
  const tileScale = Math.pow(2, camera.zoom - tileZoom);
  const tilePx = 256 * tileScale;
  const cx = lngToWorldX(camera.centerLng, camera.zoom);
  const cy = latToWorldY(camera.centerLat, camera.zoom);
  const leftWorld = cx - viewport.width / 2;
  const topWorld = cy - viewport.height / 2;

  const project = (lngLat: LngLat): { x: number; y: number } => ({
    x: lngToWorldX(lngLat[0], camera.zoom) - leftWorld,
    y: latToWorldY(lngLat[1], camera.zoom) - topWorld,
  });

  const tiles = useMemo(() => {
    if (!MAPBOX_TOKEN || !viewport.width || !viewport.height) return [];
    const maxTileIdx = Math.pow(2, tileZoom) - 1;
    const minTx = Math.floor(leftWorld / tilePx) - 1;
    const maxTx = Math.floor((leftWorld + viewport.width) / tilePx) + 1;
    const minTy = Math.max(0, Math.floor(topWorld / tilePx) - 1);
    const maxTy = Math.min(maxTileIdx, Math.floor((topWorld + viewport.height) / tilePx) + 1);
    const styleId = isDark ? 'mapbox/dark-v11' : 'mapbox/streets-v12';
    const n = maxTileIdx + 1;

    const list: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      const wrappedTx = ((tx % n) + n) % n;
      for (let ty = minTy; ty <= maxTy; ty++) {
        list.push({
          key: `${styleId}-${tileZoom}-${tx}-${ty}`,
          url: `https://api.mapbox.com/styles/v1/${styleId}/tiles/256/${tileZoom}/${wrappedTx}/${ty}@2x?access_token=${MAPBOX_TOKEN}`,
          left: tx * tilePx - leftWorld,
          top: ty * tilePx - topWorld,
        });
      }
    }
    return list;
  }, [viewport.width, viewport.height, tileZoom, tilePx, leftWorld, topWorld, isDark]);

  // Step date helper
  const stepDay = (delta: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + delta);
    onChangeDate(next);
  };

  const adjustZoom = (delta: number) => {
    setCamera((prev) => ({
      ...prev,
      zoom: Math.max(4, Math.min(17, prev.zoom + delta)),
    }));
  };

  const handleTechChipPress = (techId: number) => {
    const next = focusedTech === techId ? null : techId;
    setFocusedTech(next);
    fitAllStops(next);
  };

  const glassBg =
    Platform.OS === 'ios'
      ? isDark
        ? 'rgba(15,23,42,0.68)'
        : 'rgba(255,255,255,0.78)'
      : isDark
        ? 'rgba(15,23,42,0.94)'
        : 'rgba(255,255,255,0.96)';
  const glassBorder = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)';
  const textMain = isDark ? '#F1F5F9' : '#0F172A';
  const textMuted = isDark ? '#94A3B8' : '#64748B';
  const primary = isDark ? '#818CF8' : '#4F46E5';

  if (!MAPBOX_TOKEN) {
    return (
      <View style={[s.fallback, { backgroundColor: isDark ? '#0F172A' : '#F1F5F9' }]}>
        <SymbolView name={{ ios: 'map', android: 'map', web: 'map' }} size={40} tintColor={textMuted} />
        <Text style={{ color: textMuted, fontSize: 14, fontWeight: '600', textAlign: 'center' }}>
          Map unavailable: EXPO_PUBLIC_MAPBOX_TOKEN is not configured.
        </Text>
      </View>
    );
  }

  const selectedBadges = selectedApp ? badgesByApp.get(String(selectedApp.id)) || [] : [];
  const selectedAddress = selectedApp ? appointmentAddressText(selectedApp) : '';

  return (
    <View
      style={[s.container, { backgroundColor: isDark ? '#0B1220' : '#E5E7EB' }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== viewport.width || height !== viewport.height) {
          setViewport({ width, height });
        }
      }}
    >
      {/* ═══ INTERACTIVE MAP CANVAS ═════════════════════════════════════════ */}
      <GestureDetector gesture={mapGesture}>
        <Animated.View style={[StyleSheet.absoluteFill, canvasAnimatedStyle]}>
          {/* Mapbox Raster Tiles */}
          {tiles.map((t) => (
            <Image
              key={t.key}
              source={{ uri: t.url }}
              style={{
                position: 'absolute',
                left: t.left,
                top: t.top,
                width: tilePx + 0.5,
                height: tilePx + 0.5,
              }}
              fadeDuration={0}
            />
          ))}

          {/* Driving Routes SVG Overlay */}
          {viewport.width > 0 && viewport.height > 0 && (
            <Svg
              pointerEvents="none"
              width={viewport.width}
              height={viewport.height}
              style={StyleSheet.absoluteFill}
            >
              {techRoutes.map((route) => {
                const geom = routeGeoms[route.techId];
                if (!geom || geom.coordinates.length < 2) return null;
                const dimmed = focusedTech !== null && focusedTech !== route.techId;
                const pts = geom.coordinates
                  .map((ll) => {
                    const p = project(ll);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <React.Fragment key={route.techId}>
                    <Polyline
                      points={pts}
                      fill="none"
                      stroke={isDark ? '#0F172A' : '#FFFFFF'}
                      strokeWidth={7.5}
                      strokeOpacity={dimmed ? 0.18 : 0.88}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <Polyline
                      points={pts}
                      fill="none"
                      stroke={route.color}
                      strokeWidth={4.2}
                      strokeOpacity={dimmed ? 0.22 : 1}
                      strokeDasharray={geom.byRoad ? undefined : '7,6'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </React.Fragment>
                );
              })}
            </Svg>
          )}

          {/* Numbered Stop Markers */}
          {dayAppointments.map((app) => {
            const ll = appointmentLngLat(app);
            if (!ll) return null;
            const pos = project(ll);
            const badges = badgesByApp.get(String(app.id)) || [
              { techId: 0, name: 'Unassigned', color: '#4F46E5', number: 0 },
            ];
            const isSelected = selectedApp != null && String(selectedApp.id) === String(app.id);
            const isDimmed =
              focusedTech !== null && !badges.some((b) => b.techId === focusedTech);

            return (
              <Pressable
                key={String(app.id)}
                onPress={() => setSelectedApp(app)}
                hitSlop={10}
                style={[
                  s.markerWrap,
                  {
                    left: pos.x,
                    top: pos.y,
                    opacity: isDimmed ? 0.3 : 1,
                    zIndex: isSelected ? 20 : 10,
                    transform: [
                      { translateX: -(badges.length * 14 + 4) },
                      { translateY: -16 },
                      { scale: isSelected ? 1.18 : 1 },
                    ],
                  },
                ]}
              >
                <View
                  style={[
                    s.markerPill,
                    {
                      borderColor: isSelected ? '#FFFFFF' : isDark ? '#0F172A' : '#FFFFFF',
                      borderWidth: isSelected ? 2.5 : 2,
                      shadowOpacity: isSelected ? 0.45 : 0.28,
                    },
                  ]}
                >
                  {badges.map((b, idx) => (
                    <View
                      key={`${b.techId}-${idx}`}
                      style={[
                        s.markerBadge,
                        { backgroundColor: b.color },
                      ]}
                    >
                      <Text style={[s.markerBadgeText, { color: textColorOn(b.color) }]}>
                        {b.number > 0 ? b.number : '•'}
                      </Text>
                    </View>
                  ))}
                </View>
              </Pressable>
            );
          })}
        </Animated.View>
      </GestureDetector>

      {/* ═══ TOP DATE BAR & TECH ROUTE CHIPS ════════════════════════════════ */}
      <View pointerEvents="box-none" style={s.topOverlay}>
        <View style={[s.glassPillShadow, { shadowOpacity: isDark ? 0.45 : 0.14 }]}>
          <View style={[s.dateBar, { borderColor: glassBorder }]}>
            <BlurView
              intensity={isDark ? 65 : 80}
              tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: glassBg }]} />
            <Pressable
              onPress={() => stepDay(-1)}
              hitSlop={10}
              style={({ pressed }) => [s.dateNavBtn, pressed && { opacity: 0.6 }]}
            >
              <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} size={15} tintColor={primary} />
            </Pressable>

            <Pressable onPress={() => onChangeDate(new Date())} style={s.dateCenter}>
              <Text style={[s.dateText, { color: textMain }]} numberOfLines={1}>
                {dayHeaderLabel(selectedDate)}
              </Text>
              <View style={[s.countChip, { backgroundColor: isDark ? 'rgba(129,140,248,0.2)' : 'rgba(79,70,229,0.12)' }]}>
                <Text style={[s.countChipText, { color: primary }]}>
                  {dayAppointments.length} {dayAppointments.length === 1 ? 'stop' : 'stops'}
                </Text>
              </View>
              {routesLoading && <ActivityIndicator size="small" color={primary} style={{ marginLeft: 4 }} />}
            </Pressable>

            <Pressable
              onPress={() => stepDay(1)}
              hitSlop={10}
              style={({ pressed }) => [s.dateNavBtn, pressed && { opacity: 0.6 }]}
            >
              <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={15} tintColor={primary} />
            </Pressable>
          </View>
        </View>

        {/* Tech Route Legend Chips */}
        {techRoutes.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.legendScroll}
          >
            {techRoutes.map((route) => {
              const geom = routeGeoms[route.techId];
              const isFocused = focusedTech === route.techId;
              const isDimmed = focusedTech !== null && !isFocused;
              return (
                <Pressable
                  key={route.techId}
                  onPress={() => handleTechChipPress(route.techId)}
                  style={({ pressed }) => [
                    s.legendChip,
                    {
                      backgroundColor: isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)',
                      borderColor: isFocused ? route.color : glassBorder,
                      borderWidth: isFocused ? 1.5 : 1,
                      opacity: pressed ? 0.75 : isDimmed ? 0.55 : 1,
                    },
                  ]}
                >
                  <View style={[s.legendDot, { backgroundColor: route.color }]} />
                  <Text style={[s.legendName, { color: textMain }]} numberOfLines={1}>
                    {route.name}
                  </Text>
                  <Text style={[s.legendMeta, { color: textMuted }]}>
                    {route.stops.length}
                    {geom?.byRoad ? ` · ${formatMiles(geom.distance)} · ${formatDuration(geom.duration)}` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* ═══ RIGHT-SIDE ZOOM & FIT CONTROLS ═════════════════════════════════ */}
      <View pointerEvents="box-none" style={s.controlsCol}>
        <View style={[s.controlsCard, { backgroundColor: isDark ? 'rgba(15,23,42,0.86)' : 'rgba(255,255,255,0.92)', borderColor: glassBorder }]}>
          <Pressable onPress={() => adjustZoom(1)} style={({ pressed }) => [s.controlBtn, pressed && { opacity: 0.6 }]}>
            <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={16} tintColor={textMain} />
          </Pressable>
          <View style={[s.controlDivider, { backgroundColor: glassBorder }]} />
          <Pressable onPress={() => adjustZoom(-1)} style={({ pressed }) => [s.controlBtn, pressed && { opacity: 0.6 }]}>
            <SymbolView name={{ ios: 'minus', android: 'remove', web: 'remove' }} size={16} tintColor={textMain} />
          </Pressable>
        </View>

        {dayAppointments.length > 0 && (
          <Pressable
            onPress={() => fitAllStops(focusedTech)}
            style={({ pressed }) => [
              s.fitBtn,
              {
                backgroundColor: isDark ? 'rgba(15,23,42,0.86)' : 'rgba(255,255,255,0.92)',
                borderColor: glassBorder,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <SymbolView name={{ ios: 'scope', android: 'my_location', web: 'my_location' }} size={17} tintColor={primary} />
          </Pressable>
        )}
      </View>

      {/* ═══ EMPTY DAY BANNER ═══════════════════════════════════════════════ */}
      {dayAppointments.length === 0 && (
        <View pointerEvents="none" style={s.emptyBannerWrap}>
          <View style={[s.emptyBanner, { backgroundColor: isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)', borderColor: glassBorder }]}>
            <SymbolView name={{ ios: 'mappin.slash', android: 'location_off', web: 'location_off' }} size={18} tintColor={textMuted} />
            <Text style={{ fontSize: 13, fontWeight: '600', color: textMuted }}>
              No active appointments on this day
            </Text>
          </View>
        </View>
      )}

      {/* ═══ SLIDING BOTTOM APPOINTMENT PREVIEW SHEET ═══════════════════════ */}
      {selectedApp && (
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(160)}
          style={s.sheetWrap}
        >
          <View style={[s.sheetShadow, { shadowOpacity: isDark ? 0.55 : 0.18 }]}>
            <Pressable
              onPress={() => onOpenAppointment(selectedApp.id)}
              style={({ pressed }) => [
                s.sheetGlass,
                { borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.9)' },
                pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
              ]}
            >
              <BlurView
                intensity={isDark ? 75 : 90}
                tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
                style={StyleSheet.absoluteFill}
              />
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor:
                      Platform.OS === 'ios'
                        ? isDark
                          ? 'rgba(15,23,42,0.72)'
                          : 'rgba(255,255,255,0.82)'
                        : isDark
                          ? 'rgba(15,23,42,0.96)'
                          : 'rgba(255,255,255,0.98)',
                  },
                ]}
              />

              {/* Top meta row: stop badge(s), status, time, close button */}
              <View style={s.sheetTopRow}>
                <View style={s.sheetBadgesRow}>
                  {selectedBadges.map((b) => (
                    <View key={b.techId} style={[s.sheetStopChip, { backgroundColor: b.color }]}>
                      <Text style={[s.sheetStopChipText, { color: textColorOn(b.color) }]}>
                        #{b.number}
                      </Text>
                    </View>
                  ))}
                  <View
                    style={[
                      s.statusPill,
                      {
                        backgroundColor:
                          selectedApp.status === 1
                            ? 'rgba(16,185,129,0.16)'
                            : isDark
                              ? 'rgba(129,140,248,0.18)'
                              : 'rgba(79,70,229,0.12)',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: selectedApp.status === 1 ? '#10B981' : primary,
                      }}
                    >
                      {selectedApp.status === 1 ? 'Active' : 'Scheduled'}
                    </Text>
                  </View>
                  <Text style={[s.sheetTime, { color: textMuted }]}>
                    {formatDate(selectedApp.start, 'h:mm A')} – {formatDate(selectedApp.end, 'h:mm A')}
                  </Text>
                </View>

                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    setSelectedApp(null);
                  }}
                  hitSlop={10}
                  style={({ pressed }) => [
                    s.sheetCloseBtn,
                    { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.06)' },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={12} tintColor={textMuted} />
                </Pressable>
              </View>

              {/* Customer Name */}
              <Text style={[s.sheetCustomer, { color: textMain }]} numberOfLines={1}>
                {selectedApp.customer?.name || 'Unknown Client'}
              </Text>

              {/* Address */}
              {!!selectedAddress && (
                <View style={s.sheetAddressRow}>
                  <SymbolView name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }} size={13} tintColor={textMuted} />
                  <Text style={[s.sheetAddress, { color: textMuted }]} numberOfLines={2}>
                    {selectedAddress}
                  </Text>
                </View>
              )}

              {/* Footer: Techs + Open CTA */}
              <View style={s.sheetFooter}>
                <View style={s.sheetTechs}>
                  {(selectedApp.techs || []).map((t) => (
                    <View key={t.id} style={s.techPill}>
                      <View style={[s.techDot, { backgroundColor: t.color || primary }]} />
                      <Text style={[s.techName, { color: textMain }]} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={[s.openBtn, { backgroundColor: primary }]}>
                  <Text style={s.openBtnText}>Open</Text>
                  <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={11} tintColor="#FFFFFF" />
                </View>
              </View>
            </Pressable>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  topOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    gap: 8,
  },
  glassPillShadow: {
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    elevation: 8,
  },
  dateBar: {
    height: 44,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  dateNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dateText: {
    fontSize: 15,
    fontWeight: '700',
  },
  countChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  countChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  legendScroll: {
    gap: 6,
    paddingRight: 8,
  },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendName: {
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 110,
  },
  legendMeta: {
    fontSize: 11,
    fontWeight: '600',
  },
  controlsCol: {
    position: 'absolute',
    right: 12,
    top: 112,
    gap: 8,
    alignItems: 'center',
  },
  controlsCard: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
  controlBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlDivider: {
    height: StyleSheet.hairlineWidth,
  },
  fitBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
  emptyBannerWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 20,
    alignItems: 'center',
  },
  emptyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 5,
  },
  markerWrap: {
    position: 'absolute',
  },
  markerPill: {
    flexDirection: 'row',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 5,
    elevation: 6,
  },
  markerBadge: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markerBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sheetWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
  },
  sheetShadow: {
    borderRadius: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 14,
  },
  sheetGlass: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  sheetTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  sheetStopChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
  },
  sheetStopChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 7,
  },
  sheetTime: {
    fontSize: 12,
    fontWeight: '600',
  },
  sheetCloseBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCustomer: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 2,
  },
  sheetAddressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
  },
  sheetAddress: {
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 10,
  },
  sheetTechs: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  techPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  techDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  techName: {
    fontSize: 12,
    fontWeight: '600',
  },
  openBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 11,
  },
  openBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
