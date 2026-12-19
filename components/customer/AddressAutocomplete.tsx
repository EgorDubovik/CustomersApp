import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';

export interface AddressPrediction {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
}

export interface ParsedPlaceAddress {
  line1: string;
  line2?: string;
  city?: string;
  state?: string;
  zip?: string;
}

function makeSessionToken(): string {
  const rand = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${rand()}${rand()}-${rand()}-4${rand().slice(1)}-${((parseInt(rand()[0], 16) & 0x3) | 0x8).toString(16)}${rand().slice(1)}-${rand()}${rand()}${rand()}`;
}

/**
 * Queries the NestJS Google Places proxy as the user types in the street input.
 * Triggered only from user input handlers so pre-fills / AI fills / selections
 * never trigger redundant autocomplete requests.
 */
export function useAddressAutocomplete(token: string | null) {
  const [predictions, setPredictions] = useState<AddressPrediction[]>([]);
  const [loading, setLoading] = useState(false);
  const [selecting, setSelecting] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPending = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPending();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [cancelPending]);

  const clearSuggestions = useCallback(() => {
    cancelPending();
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setPredictions([]);
    setLoading(false);
  }, [cancelPending]);

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      setPredictions([]);
      setLoading(false);
    }, 200);
  }, []);

  const onQueryChange = useCallback(
    (text: string) => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      cancelPending();

      const query = text.trim();
      if (!token || !API_URL || query.length < 3) {
        setPredictions([]);
        setLoading(false);
        return;
      }

      if (!sessionTokenRef.current) {
        sessionTokenRef.current = makeSessionToken();
      }
      const sessionToken = sessionTokenRef.current;

      setLoading(true);
      debounceRef.current = setTimeout(async () => {
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          const qs = new URLSearchParams({ input: query, sessionToken }).toString();
          const res = await fetch(`${API_URL}/customers/address-autocomplete?${qs}`, {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
            signal: controller.signal,
          });
          if (!res.ok) {
            setPredictions([]);
            return;
          }
          const data = await res.json();
          setPredictions(Array.isArray(data?.predictions) ? data.predictions : []);
        } catch (err: any) {
          if (err?.name !== 'AbortError') {
            console.warn('Address autocomplete error:', err?.message || err);
            setPredictions([]);
          }
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
            setLoading(false);
          }
        }
      }, 250);
    },
    [token, cancelPending],
  );

  const selectPrediction = useCallback(
    async (prediction: AddressPrediction): Promise<ParsedPlaceAddress | null> => {
      clearSuggestions();
      if (!token || !API_URL) return null;

      const sessionToken = sessionTokenRef.current;
      sessionTokenRef.current = null;
      setSelecting(true);
      try {
        const params = new URLSearchParams({ placeId: prediction.placeId });
        if (sessionToken) params.set('sessionToken', sessionToken);
        const res = await fetch(`${API_URL}/customers/address-details?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });
        if (!res.ok) return null;
        return (await res.json()) as ParsedPlaceAddress;
      } catch (err: any) {
        console.warn('Address details error:', err?.message || err);
        return null;
      } finally {
        setSelecting(false);
      }
    },
    [token, clearSuggestions],
  );

  return {
    predictions,
    loading,
    selecting,
    onQueryChange,
    selectPrediction,
    clearSuggestions,
    scheduleHide,
  };
}

export function AddressSuggestionsList({
  predictions,
  onSelect,
  isDark,
}: {
  predictions: AddressPrediction[];
  onSelect: (prediction: AddressPrediction) => void;
  isDark: boolean;
}) {
  if (predictions.length === 0) return null;

  const borderColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  const bg = isDark ? '#252529' : '#f8f9fb';
  const mainColor = isDark ? '#f8fafc' : '#0f172a';
  const subColor = isDark ? '#94a3b8' : '#64748b';
  const pinColor = isDark ? '#60a5fa' : '#007aff';

  return (
    <View style={[styles.list, { backgroundColor: bg, borderTopColor: borderColor, borderBottomColor: borderColor }]}>
      {predictions.map((item, idx) => (
        <Pressable
          key={item.placeId}
          onPress={() => onSelect(item)}
          style={({ pressed }) => [
            styles.item,
            idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: borderColor },
            pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)' },
          ]}
        >
          <SymbolView
            name={{ ios: 'mappin.circle.fill', android: 'location_on', web: 'location_on' }}
            size={16}
            tintColor={pinColor}
          />
          <View style={styles.textWrap}>
            <Text style={[styles.mainText, { color: mainColor }]} numberOfLines={1}>
              {item.mainText || item.description}
            </Text>
            {!!item.secondaryText && (
              <Text style={[styles.secondaryText, { color: subColor }]} numberOfLines={1}>
                {item.secondaryText}
              </Text>
            )}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function AddressAutocompleteSpinner({ visible, isDark }: { visible: boolean; isDark: boolean }) {
  if (!visible) return null;
  return <ActivityIndicator size="small" color={isDark ? '#60a5fa' : '#007aff'} style={{ marginLeft: 8 }} />;
}

const styles = StyleSheet.create({
  list: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  textWrap: {
    flex: 1,
    gap: 1,
  },
  mainText: {
    fontSize: 15,
    fontWeight: '600',
  },
  secondaryText: {
    fontSize: 12,
  },
});
