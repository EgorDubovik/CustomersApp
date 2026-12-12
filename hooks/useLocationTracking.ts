import * as Battery from 'expo-battery';
import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { isWithinLocationSchedule, parseLocationSharingConfig } from '@/utils/locationSharing';
import {
  isLocationTrackingSupported,
  sendImmediateLocationPing,
  stopLocationTracking,
  syncLocationTracking,
} from '@/utils/locationTracking';

const SCHEDULE_CHECK_INTERVAL_MS = 60_000;
const FOREGROUND_HEARTBEAT_MS = 5 * 60_000;

/**
 * Keeps the device's background + foreground location sharing synchronized with
 * the authenticated user's settings and schedule.
 */
export function useLocationTracking() {
  const { token, user } = useAuth();
  const rawSetting = user?.settings?.locationSharing;

  const config = useMemo(() => parseLocationSharingConfig(rawSetting), [rawSetting]);
  const configRef = useRef(config);
  configRef.current = config;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const lastHeartbeatRef = useRef(0);

  // Sync whenever token or locationSharing setting changes
  useEffect(() => {
    if (!token) {
      stopLocationTracking(null);
      return;
    }

    syncLocationTracking(token, config, { sendNow: true }).then((status) => {
      if (status === 'active') lastHeartbeatRef.current = Date.now();
    });
  }, [token, config]);

  // Re-sync on app foreground resume, battery charging transitions, and schedule boundaries
  useEffect(() => {
    if (!token || !isLocationTrackingSupported) return;

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && tokenRef.current) {
        syncLocationTracking(tokenRef.current, configRef.current, { sendNow: true }).then((status) => {
          if (status === 'active') lastHeartbeatRef.current = Date.now();
        });
      }
    });

    const batterySub = Battery.addBatteryStateListener(() => {
      if (tokenRef.current && configRef.current.enabled) {
        syncLocationTracking(tokenRef.current, configRef.current, { sendNow: false });
      }
    });

    const interval = setInterval(() => {
      const activeToken = tokenRef.current;
      const cfg = configRef.current;
      if (!activeToken || !cfg.enabled) return;

      if (!isWithinLocationSchedule(cfg)) {
        // Schedule window ended while app was open -> stop right away
        stopLocationTracking(activeToken);
        return;
      }

      if (AppState.currentState === 'active' && Date.now() - lastHeartbeatRef.current >= FOREGROUND_HEARTBEAT_MS) {
        sendImmediateLocationPing(activeToken, cfg, false).then((ok) => {
          if (ok) lastHeartbeatRef.current = Date.now();
        });
      }
    }, SCHEDULE_CHECK_INTERVAL_MS);

    return () => {
      appStateSub.remove();
      batterySub.remove();
      clearInterval(interval);
    };
  }, [token]);
}
