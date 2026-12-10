import { MAPBOX_TOKEN } from '@/constants/Config';
import { parseLocalDateTime } from './weeks';

export type LngLat = [number, number];

export interface MapAppointment {
  id: number | string;
  start: string | Date;
  end: string | Date;
  status?: number;
  customer?: { name?: string };
  techs?: { id: number; name: string; color: string }[];
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  job?: {
    id?: number;
    services?: { title: string }[];
    address?: {
      full?: string;
      line1?: string;
      city?: string;
      state?: string;
      zip?: string;
      lat?: number | string | null;
      lon?: number | string | null;
      lng?: number | string | null;
    } | null;
  } | null;
}

export interface RouteStop {
  app: MapAppointment;
  lngLat: LngLat;
  /** 1-based order of this stop in the technician's day */
  number: number;
}

export interface TechRoute {
  techId: number;
  name: string;
  color: string;
  stops: RouteStop[];
}

export interface StopBadge {
  techId: number;
  name: string;
  color: string;
  number: number;
}

export interface RouteGeometry {
  coordinates: LngLat[];
  /** seconds */
  duration: number;
  /** meters */
  distance: number;
  /** false → Directions failed, coordinates are straight lines between stops */
  byRoad: boolean;
}

export function appointmentLngLat(app: MapAppointment): LngLat | null {
  const lat = Number(app.lat ?? app.job?.address?.lat);
  const lon = Number(app.lng ?? app.job?.address?.lon ?? app.job?.address?.lng);
  return lat && lon && Number.isFinite(lat) && Number.isFinite(lon) ? [lon, lat] : null;
}

export function appointmentAddressText(app: MapAppointment): string {
  if (app.address) return app.address;
  const a = app.job?.address;
  if (!a) return '';
  if (a.full) return a.full;
  const parts = [a.line1, [a.city, a.state].filter(Boolean).join(', '), a.zip].filter(Boolean);
  return parts.join(' ');
}

/** Groups appointments by technician; each technician's stops are numbered 1..N by start time. */
export function buildTechRoutes(appointments: MapAppointment[]): TechRoute[] {
  const sorted = [...appointments].sort(
    (a, b) => parseLocalDateTime(a.start).getTime() - parseLocalDateTime(b.start).getTime(),
  );
  const routes = new Map<number, TechRoute>();
  sorted.forEach((app) => {
    const lngLat = appointmentLngLat(app);
    if (!lngLat) return;
    (app.techs || []).forEach((tech) => {
      if (!routes.has(tech.id)) {
        routes.set(tech.id, {
          techId: tech.id,
          name: tech.name,
          color: tech.color || '#4F46E5',
          stops: [],
        });
      }
      const route = routes.get(tech.id)!;
      route.stops.push({ app, lngLat, number: route.stops.length + 1 });
    });
  });
  return [...routes.values()];
}

// Directions results cached by coordinate list
const cache = new Map<string, Promise<RouteGeometry>>();
const MAX_COORDS = 25;

const straight = (coords: LngLat[]): RouteGeometry => ({
  coordinates: coords,
  duration: 0,
  distance: 0,
  byRoad: false,
});

const fetchChunk = async (coords: LngLat[]): Promise<RouteGeometry> => {
  if (!MAPBOX_TOKEN) throw new Error('Missing MAPBOX_TOKEN');
  const path = coords.map((c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`).join(';');
  const res = await fetch(
    `https://api.mapbox.com/directions/v5/mapbox/driving/${path}?geometries=geojson&overview=full&access_token=${MAPBOX_TOKEN}`,
  );
  if (!res.ok) throw new Error(`Directions ${res.status}`);
  const route = (await res.json())?.routes?.[0];
  if (!route) throw new Error('No route');
  return {
    coordinates: route.geometry.coordinates,
    duration: route.duration,
    distance: route.distance,
    byRoad: true,
  };
};

/** Driving route through the stops in order; falls back to straight lines if Directions fails. */
export function fetchRoute(coords: LngLat[]): Promise<RouteGeometry> {
  const key = coords.map((c) => c.join(',')).join(';');
  if (!cache.has(key)) {
    const chunks: LngLat[][] = [];
    for (let i = 0; i < coords.length - 1; i += MAX_COORDS - 1) {
      chunks.push(coords.slice(i, i + MAX_COORDS));
    }
    const promise = Promise.all(chunks.map(fetchChunk))
      .then((parts) => ({
        coordinates: parts.flatMap((p, i) => (i === 0 ? p.coordinates : p.coordinates.slice(1))),
        duration: parts.reduce((s, p) => s + p.duration, 0),
        distance: parts.reduce((s, p) => s + p.distance, 0),
        byRoad: true,
      }))
      .catch((err) => {
        console.warn('Mapbox Directions failed, drawing straight lines:', err);
        cache.delete(key);
        return straight(coords);
      });
    cache.set(key, promise);
  }
  return cache.get(key)!;
}

export function formatDuration(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rem = min % 60;
  return rem ? `${h} h ${rem} min` : `${h} h`;
}

export function formatMiles(meters: number): string {
  return `${(meters / 1609.344).toFixed(1)} mi`;
}

/** Black or white text, whichever reads better on the given hex background. */
export function textColorOn(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  if (!m) return '#FFFFFF';
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#0F172A' : '#FFFFFF';
}

// ─── Web Mercator Projection (256px tiles) ───────────────────────────────────

const TILE_SIZE = 256;

export function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

export function latToWorldY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return y * TILE_SIZE * Math.pow(2, zoom);
}

export function worldXToLng(x: number, zoom: number): number {
  return (x / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}

export function worldYToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function fitBoundsCamera(
  points: LngLat[],
  viewportW: number,
  viewportH: number,
  padding = 72,
): { centerLng: number; centerLat: number; zoom: number } {
  if (points.length === 0) {
    return { centerLng: -96.7471829, centerLat: 33.113929, zoom: 11 };
  }
  if (points.length === 1) {
    return { centerLng: points[0][0], centerLat: points[0][1], zoom: 13 };
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const centerLng = (minLng + maxLng) / 2;
  const centerLat = (minLat + maxLat) / 2;

  const usableW = Math.max(80, viewportW - padding * 2);
  const usableH = Math.max(80, viewportH - padding * 2);

  // Measure span at zoom 0 (256px world)
  const dx = Math.abs(lngToWorldX(maxLng, 0) - lngToWorldX(minLng, 0));
  const dy = Math.abs(latToWorldY(minLat, 0) - latToWorldY(maxLat, 0));

  const zoomX = dx > 1e-9 ? Math.log2(usableW / dx) : 14;
  const zoomY = dy > 1e-9 ? Math.log2(usableH / dy) : 14;
  const zoom = Math.max(4, Math.min(15, Math.min(zoomX, zoomY)));

  return { centerLng, centerLat, zoom };
}
