import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TelnyxCallState } from '@telnyx/react-voice-commons-sdk';
import { useAuth } from '../context/AuthContext';
import { formatClock } from './calls/helpers';
import { ACTIVE_CALL_ROUTE, useActiveCall, useCallSeconds } from '../hooks/useActiveCall.android';
import { customerNumberOf, findCustomerName, formatPhoneForDisplay } from '../utils/callerLabel.android';

export function ActiveCallBanner() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const { call, state } = useActiveCall();
  const seconds = useCallSeconds(call, state);
  const [name, setName] = useState<string | null>(null);

  const number = call ? (call.isIncoming ? customerNumberOf(call) : call.destination) : null;

  useEffect(() => {
    setName(null);
    if (!number || !token) return;
    let cancelled = false;
    findCustomerName(number, token).then((n) => !cancelled && setName(n));
    return () => {
      cancelled = true;
    };
  }, [number, token]);

  const talking = state === TelnyxCallState.ACTIVE || state === TelnyxCallState.HELD;
  const ringing = state === TelnyxCallState.RINGING || state === TelnyxCallState.CONNECTING;
  const live = talking || ringing;
  if (!call || !live || pathname === ACTIVE_CALL_ROUTE) return null;

  const status =
    call.isIncoming && state === TelnyxCallState.RINGING
      ? 'Incoming…'
      : ringing
        ? 'Calling…'
        : state === TelnyxCallState.HELD
          ? 'On hold'
          : formatClock(seconds);

  return (
    <Pressable
      onPress={() => router.push(ACTIVE_CALL_ROUTE as any)}
      style={({ pressed }) => ({
        position: 'absolute',
        bottom: insets.bottom + 58,
        left: 12,
        right: 12,
        zIndex: 1000,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: '#16A34A',
        opacity: pressed ? 0.85 : 1,
        elevation: 8,
      })}
    >
      <SymbolView name={{ ios: 'phone.fill', android: 'call', web: 'call' }} size={16} tintColor="#fff" />
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#fff', fontWeight: '700' }} numberOfLines={1}>
          {name || (number ? formatPhoneForDisplay(number) : 'Call')}
        </Text>
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12 }}>Tap to return to call</Text>
      </View>
      <Text style={{ color: '#fff', fontWeight: '600', fontVariant: ['tabular-nums'] }}>{status}</Text>
    </Pressable>
  );
}
