import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useSocket, useSocketEvent } from '@/context/SocketContext';
import { LOCATION_EXPIRE_MS, TechnicianLocation } from '@/utils/locationSharing';

export function useTechnicianLocations(enabled = true) {
  const { token } = useAuth();
  const { reconnectCount } = useSocket();
  const [locationsMap, setLocationsMap] = useState<Record<number, TechnicianLocation>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchLocations = useCallback(async () => {
    if (!enabled || !token || !API_URL) return;
    try {
      const response = await fetch(`${API_URL}/location`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      if (!response.ok) return;
      const data = await response.json();
      const list: TechnicianLocation[] = Array.isArray(data?.locations) ? data.locations : [];
      const next: Record<number, TechnicianLocation> = {};
      for (const loc of list) {
        if (loc && typeof loc.userId === 'number' && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
          next[loc.userId] = loc;
        }
      }
      setLocationsMap(next);
      setNowMs(Date.now());
    } catch (err) {
      console.warn('[location] Failed to fetch technician locations:', err);
    }
  }, [enabled, token]);

  useEffect(() => {
    if (!enabled || !token) return;
    fetchLocations();
  }, [enabled, token, reconnectCount, fetchLocations]);

  useSocketEvent<TechnicianLocation>('location:updated', (loc) => {
    if (!enabled) return;
    if (!loc || typeof loc.userId !== 'number' || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return;
    setLocationsMap((prev) => ({ ...prev, [loc.userId]: loc }));
    setNowMs(Date.now());
  });

  useSocketEvent<{ userId?: number }>('location:removed', (payload) => {
    if (!enabled) return;
    const uid = payload?.userId;
    if (typeof uid !== 'number') return;
    setLocationsMap((prev) => {
      if (!(uid in prev)) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  });

  // Periodically refresh relative ages and drop expired entries past TTL
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setLocationsMap((prev) => {
        let changed = false;
        const next: Record<number, TechnicianLocation> = {};
        for (const [id, loc] of Object.entries(prev)) {
          if (now - loc.updatedAt <= LOCATION_EXPIRE_MS) {
            next[Number(id)] = loc;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 30_000);
    return () => clearInterval(timer);
  }, [enabled]);

  const locations = useMemo(
    () => Object.values(locationsMap).sort((a, b) => a.name.localeCompare(b.name)),
    [locationsMap],
  );

  return { locations, locationsMap, nowMs, refresh: fetchLocations };
}
