import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { API_URL } from '../constants/Config';
import * as storage from './storage';
import {
  formatTime12h,
  isWithinLocationSchedule,
  LocationSharingConfig,
  parseLocationSharingConfig,
} from './locationSharing';

export const LOCATION_TASK_NAME = 'apexflow-background-location';
const CONFIG_STORAGE_KEY = 'location_sharing_config';

export const isLocationTrackingSupported = Platform.OS === 'ios' || Platform.OS === 'android';

type TrackingProfile = 'charging' | 'low-battery' | 'normal';

let currentProfile: TrackingProfile | null = null;
let lastPingAtMs = 0;
let lastBatterySent: number | null = null;

interface BatterySnapshot {
  battery: number | null;
  isCharging: boolean | null;
}

export async function readBatterySnapshot(): Promise<BatterySnapshot> {
  if (!isLocationTrackingSupported) return { battery: null, isCharging: null };
  try {
    const [level, state] = await Promise.all([
      Battery.getBatteryLevelAsync().catch(() => -1),
      Battery.getBatteryStateAsync().catch(() => Battery.BatteryState.UNKNOWN),
    ]);
    const battery = typeof level === 'number' && level >= 0 && level <= 1 ? Math.round(level * 100) : null;
    const isCharging =
      state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL
        ? true
        : state === Battery.BatteryState.UNPLUGGED
          ? false
          : null;
    return { battery, isCharging };
  } catch {
    return { battery: null, isCharging: null };
  }
}

function selectProfile(snap: BatterySnapshot): TrackingProfile {
  if (snap.isCharging) return 'charging';
  if (snap.battery !== null && snap.battery <= 20) return 'low-battery';
  return 'normal';
}

function buildLocationOptions(
  profile: TrackingProfile,
  config: LocationSharingConfig,
): Location.LocationTaskOptions {
  const endLabel = config.scheduleEnabled ? ` until ${formatTime12h(config.endTime)}` : '';
  const foregroundService = {
    notificationTitle: 'ApexFlow Location Sharing',
    notificationBody: `Sharing location with your team${endLabel}`,
    notificationColor: '#4F46E5',
  };

  if (profile === 'charging') {
    return {
      accuracy: Location.Accuracy.High,
      distanceInterval: 75,
      timeInterval: 45_000,
      deferredUpdatesInterval: 45_000,
      deferredUpdatesDistance: 75,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.AutomotiveNavigation,
      foregroundService,
    };
  }

  if (profile === 'low-battery') {
    return {
      accuracy: Location.Accuracy.Low,
      distanceInterval: 500,
      timeInterval: 300_000,
      deferredUpdatesInterval: 300_000,
      deferredUpdatesDistance: 500,
      pausesUpdatesAutomatically: true,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.Other,
      foregroundService,
    };
  }

  // Default balanced mode (~2-4% battery over an 8-hour shift)
  return {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 150,
    timeInterval: 120_000,
    deferredUpdatesInterval: 120_000,
    deferredUpdatesDistance: 150,
    pausesUpdatesAutomatically: true,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.Other,
    foregroundService,
  };
}

export async function cacheLocationConfig(config: LocationSharingConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn('[location] Failed to cache config:', err);
  }
}

async function readCachedLocationConfig(): Promise<LocationSharingConfig> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_STORAGE_KEY);
    return parseLocationSharingConfig(raw);
  } catch {
    return parseLocationSharingConfig(null);
  }
}

async function sendLocationPing(
  token: string,
  coords: Location.LocationObjectCoords,
  snap: BatterySnapshot,
): Promise<{ active: boolean } | null> {
  if (!API_URL) return null;
  try {
    const response = await fetch(`${API_URL}/location/ping`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: typeof coords.accuracy === 'number' && coords.accuracy >= 0 ? coords.accuracy : null,
        speed: typeof coords.speed === 'number' && coords.speed >= 0 ? coords.speed : null,
        heading: typeof coords.heading === 'number' && coords.heading >= 0 ? coords.heading : null,
        battery: snap.battery,
        isCharging: snap.isCharging,
      }),
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    lastPingAtMs = Date.now();
    lastBatterySent = snap.battery;
    return data && typeof data.active === 'boolean' ? data : { active: true };
  } catch (err) {
    console.warn('[location] Ping failed:', err);
    return null;
  }
}

export async function clearServerLocation(token: string | null | undefined): Promise<void> {
  if (!token || !API_URL) return;
  try {
    await fetch(`${API_URL}/location`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    console.warn('[location] Failed to clear location on server:', err);
  }
}

export async function stopLocationTracking(token?: string | null): Promise<void> {
  currentProfile = null;
  if (isLocationTrackingSupported) {
    try {
      const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
      if (started) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
      }
    } catch (err) {
      console.warn('[location] Failed to stop background updates:', err);
    }
  }
  if (token) {
    await clearServerLocation(token);
  }
}

async function startOrUpdateBackgroundTask(
  profile: TrackingProfile,
  config: LocationSharingConfig,
): Promise<void> {
  if (!isLocationTrackingSupported) return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
    if (started && currentProfile === profile) return;
    if (started) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, buildLocationOptions(profile, config));
    currentProfile = profile;
  } catch (err) {
    console.warn('[location] Failed to start background location updates:', err);
  }
}

export async function getLocationPermissionStatus(): Promise<{ foreground: boolean; background: boolean }> {
  if (!isLocationTrackingSupported) return { foreground: false, background: false };
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    const bg = await Location.getBackgroundPermissionsAsync();
    return { foreground: fg.granted, background: bg.granted };
  } catch {
    return { foreground: false, background: false };
  }
}

export async function requestLocationPermissions(): Promise<{ foreground: boolean; background: boolean }> {
  if (!isLocationTrackingSupported) return { foreground: false, background: false };
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return { foreground: false, background: false };
    const bg = await Location.requestBackgroundPermissionsAsync();
    return { foreground: true, background: bg.granted };
  } catch (err) {
    console.warn('[location] Permission request failed:', err);
    return { foreground: false, background: false };
  }
}

/**
 * Sends a single immediate location ping (used on app launch/resume, settings enable,
 * and as a low-frequency foreground heartbeat).
 */
export async function sendImmediateLocationPing(
  token: string,
  config: LocationSharingConfig,
  force = false,
): Promise<boolean> {
  if (!isLocationTrackingSupported) return false;
  if (!isWithinLocationSchedule(config)) return false;

  const snap = await readBatterySnapshot();
  const batteryDelta =
    snap.battery !== null && lastBatterySent !== null ? Math.abs(snap.battery - lastBatterySent) : 0;
  const elapsed = Date.now() - lastPingAtMs;

  if (!force && elapsed < 45_000 && batteryDelta < 5) {
    return true;
  }

  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return false;

    const accuracy =
      snap.isCharging
        ? Location.Accuracy.High
        : snap.battery !== null && snap.battery <= 20
          ? Location.Accuracy.Low
          : Location.Accuracy.Balanced;

    let pos = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
    if (!pos) {
      pos = await Location.getCurrentPositionAsync({ accuracy });
    }
    if (!pos?.coords) return false;

    const result = await sendLocationPing(token, pos.coords, snap);
    if (result && !result.active) {
      await stopLocationTracking(null);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[location] Immediate ping failed:', err);
    return false;
  }
}

/**
 * Aligns background + immediate location tracking with the signed-in user's
 * configured schedule, permissions, and current battery state.
 */
export async function syncLocationTracking(
  token: string | null,
  config: LocationSharingConfig,
  options: { sendNow?: boolean } = {},
): Promise<'active' | 'paused' | 'stopped' | 'no-permission'> {
  await cacheLocationConfig(config);

  if (!token || !config.enabled) {
    await stopLocationTracking(token);
    return 'stopped';
  }

  if (!isWithinLocationSchedule(config)) {
    await stopLocationTracking(token);
    return 'paused';
  }

  if (!isLocationTrackingSupported) {
    return 'stopped';
  }

  const perms = await getLocationPermissionStatus();
  if (!perms.foreground) {
    return 'no-permission';
  }

  const snap = await readBatterySnapshot();
  const profile = selectProfile(snap);

  if (perms.background) {
    await startOrUpdateBackgroundTask(profile, config);
  }

  if (options.sendNow) {
    await sendImmediateLocationPing(token, config, true);
  }

  return 'active';
}

// Top-level background task definition required by expo-task-manager.
// Imported once at root layout startup so iOS/Android can wake it cleanly.
if (isLocationTrackingSupported) {
  TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
    if (error) {
      console.warn('[location-task] Background task error:', error.message);
      return;
    }

    const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
    const latest = locations?.[locations.length - 1];
    if (!latest?.coords) return;

    const [token, config] = await Promise.all([
      storage.getItem('auth_token'),
      readCachedLocationConfig(),
    ]);

    if (!token || !isWithinLocationSchedule(config)) {
      await stopLocationTracking(token);
      return;
    }

    const snap = await readBatterySnapshot();
    const result = await sendLocationPing(token, latest.coords, snap);
    if (result && !result.active) {
      await stopLocationTracking(null);
      return;
    }

    // Dynamically adjust polling profile if charging state or low-battery threshold changed
    const nextProfile = selectProfile(snap);
    if (currentProfile && nextProfile !== currentProfile) {
      await startOrUpdateBackgroundTask(nextProfile, config);
    }
  });
}
