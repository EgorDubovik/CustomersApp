import { Linking, Platform } from 'react-native';
import type { NavigationMap } from '@/context/SettingsContext';

export interface LocationSharingConfig {
  enabled: boolean;
  scheduleEnabled: boolean;
  timezone: string;
  days: number[]; // 0 = Sun .. 6 = Sat
  startTime: string; // 'HH:mm'
  endTime: string; // 'HH:mm'
  shareWithTechnicians: boolean;
}

export interface TechnicianLocation {
  userId: number;
  name: string;
  color: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  battery: number | null;
  isCharging: boolean | null;
  speed: number | null;
  heading: number | null;
  updatedAt: number;
  shareWithTechnicians: boolean;
}

export const LOCATION_STALE_MS = 10 * 60 * 1000;
export const LOCATION_EXPIRE_MS = 30 * 60 * 1000;

export function getDeviceTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string') return tz;
  } catch {}
  return 'America/Chicago';
}

export function getDefaultLocationSharingConfig(): LocationSharingConfig {
  return {
    enabled: false,
    scheduleEnabled: true,
    timezone: getDeviceTimezone(),
    days: [1, 2, 3, 4, 5],
    startTime: '08:00',
    endTime: '18:00',
    shareWithTechnicians: true,
  };
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export const WEEKDAY_CHIPS: { day: number; short: string }[] = [
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
  { day: 0, short: 'Sun' },
];

export function timeStringToMinutes(value: string): number {
  const m = TIME_RE.exec(value);
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function timeStringToDate(hhmm: string): Date {
  const d = new Date();
  const m = TIME_RE.exec(hhmm);
  d.setHours(m ? Number(m[1]) : 8, m ? Number(m[2]) : 0, 0, 0);
  return d;
}

export function dateToTimeString(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatTime12h(hhmm: string): string {
  const m = TIME_RE.exec(hhmm);
  if (!m) return hhmm;
  const h24 = Number(m[1]);
  const min = m[2];
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${suffix}`;
}

export function parseLocationSharingConfig(raw?: string | null): LocationSharingConfig {
  const fallback = getDefaultLocationSharingConfig();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const days: number[] = Array.isArray(parsed.days)
      ? Array.from(
          new Set<number>(
            parsed.days.map((d: unknown) => Number(d)).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6),
          ),
        ).sort((a, b) => a - b)
      : fallback.days;

    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : fallback.enabled,
      scheduleEnabled: typeof parsed.scheduleEnabled === 'boolean' ? parsed.scheduleEnabled : fallback.scheduleEnabled,
      timezone: typeof parsed.timezone === 'string' && parsed.timezone ? parsed.timezone : fallback.timezone,
      days,
      startTime: typeof parsed.startTime === 'string' && TIME_RE.test(parsed.startTime) ? parsed.startTime : fallback.startTime,
      endTime: typeof parsed.endTime === 'string' && TIME_RE.test(parsed.endTime) ? parsed.endTime : fallback.endTime,
      shareWithTechnicians:
        typeof parsed.shareWithTechnicians === 'boolean' ? parsed.shareWithTechnicians : fallback.shareWithTechnicians,
    };
  } catch {
    return fallback;
  }
}

export function isWithinLocationSchedule(config: LocationSharingConfig, now: Date = new Date()): boolean {
  if (!config.enabled) return false;
  if (!config.scheduleEnabled) return true;
  if (!config.days.length) return false;

  let currentDay = now.getDay();
  let currentMinutes = now.getHours() * 60 + now.getMinutes();

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: config.timezone || getDeviceTimezone(),
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);

    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value;
    const hourStr = parts.find((p) => p.type === 'hour')?.value;
    const minStr = parts.find((p) => p.type === 'minute')?.value;
    if (weekdayStr && weekdayStr in WEEKDAY_MAP && hourStr != null && minStr != null) {
      currentDay = WEEKDAY_MAP[weekdayStr];
      currentMinutes = (Number(hourStr) % 24) * 60 + Number(minStr);
    }
  } catch {
    // Fallback to local device clock if Intl timezone fails
  }

  const startMinutes = timeStringToMinutes(config.startTime);
  const endMinutes = timeStringToMinutes(config.endTime);

  if (startMinutes === endMinutes) {
    return config.days.includes(currentDay);
  }
  if (startMinutes < endMinutes) {
    return config.days.includes(currentDay) && currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  // Overnight shift (e.g. 22:00 – 06:00)
  if (currentMinutes >= startMinutes) {
    return config.days.includes(currentDay);
  }
  if (currentMinutes < endMinutes) {
    const prevDay = (currentDay + 6) % 7;
    return config.days.includes(prevDay);
  }
  return false;
}

export function formatDaysSummary(days: number[]): string {
  if (!days.length) return 'No days selected';
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.join(',') === '1,2,3,4,5') return 'Mon–Fri';
  if (sorted.join(',') === '1,2,3,4,5,6') return 'Mon–Sat';
  if (sorted.join(',') === '0,6') return 'Weekends';
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => sorted.includes(d));
  return ordered.map((d) => labels[d]).join(', ');
}

export function formatScheduleStatus(config: LocationSharingConfig, now: Date = new Date()): string {
  if (!config.enabled) return 'Off';
  if (!config.scheduleEnabled) return 'Active anytime';
  const range = `${formatTime12h(config.startTime)} – ${formatTime12h(config.endTime)}`;
  const days = formatDaysSummary(config.days);
  const active = isWithinLocationSchedule(config, now);
  return active ? `Active now · ${days}, ${range}` : `Paused outside hours · ${days}, ${range}`;
}

export function isLocationStale(updatedAt: number, nowMs: number = Date.now()): boolean {
  return nowMs - updatedAt >= LOCATION_STALE_MS;
}

export function formatLocationAge(updatedAt: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAt) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export function getTechInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getTechFirstName(name: string): string {
  return (name || '').trim().split(/\s+/)[0] || 'Tech';
}

export function getBatteryColor(battery: number | null, isCharging?: boolean | null): string {
  if (battery === null) return '#94A3B8';
  if (isCharging) return '#10B981';
  if (battery <= 15) return '#EF4444';
  if (battery <= 30) return '#F59E0B';
  return '#22C55E';
}

export function formatSpeedMph(speedMs: number | null): string | null {
  if (speedMs === null || speedMs < 1.2) return null;
  const mph = Math.round(speedMs * 2.23694);
  return mph >= 2 ? `${mph} mph` : null;
}

export async function openNavigationToCoords(
  lat: number,
  lng: number,
  label: string,
  preferredMap: NavigationMap,
): Promise<void> {
  const encodedLabel = encodeURIComponent(label || 'Technician');
  const url =
    preferredMap === 'google' || Platform.OS === 'android'
      ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
      : `http://maps.apple.com/?daddr=${lat},${lng}&q=${encodedLabel}`;

  try {
    await Linking.openURL(url);
  } catch (err) {
    console.warn('[location] Failed to open maps navigation:', err);
  }
}
