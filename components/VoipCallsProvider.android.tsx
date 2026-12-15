import { TelnyxCallState, TelnyxVoiceApp } from '@telnyx/react-voice-commons-sdk';
import { useEffect, useRef } from 'react';
import { NativeModules } from 'react-native';
import { API_URL } from '../constants/Config';
import { useAuth } from '../context/AuthContext';
import { labelIncomingCall } from '../utils/callerLabel.android';
import { keepConnectedWhileActive, startVoipCalls, voipClient } from '../utils/voipCalls.android';

export function VoipCallsProvider({ children }: { children: React.ReactNode }) {
  const { token, isStaff, companyEmployees } = useAuth();
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const employeesRef = useRef(companyEmployees);
  employeesRef.current = companyEmployees;

  // Sync employee phone map + auth token to Android SharedPreferences so background/killed
  // FCM incoming call notifications can resolve technician & CRM customer names natively.
  useEffect(() => {
    const map: Record<string, string> = {};
    for (const emp of companyEmployees) {
      const clean = (emp.phone ?? '').replace(/\D/g, '').slice(-10);
      if (clean.length === 10 && emp.name) {
        map[clean] = `${emp.name} (tech)`;
      }
    }
    NativeModules.VoicePnBridge?.saveCallerLookupConfig?.(
      API_URL,
      token ?? '',
      JSON.stringify(map),
    ).catch(() => undefined);
  }, [token, companyEmployees]);

  useEffect(() => {
    if (!token || !isStaff) return;
    let cancelled = false;
    let stopWatching: (() => void) | null = null;
    startVoipCalls(token)
      .catch((e) => console.warn('[voip-android] Could not enable incoming calls', e))
      .finally(() => {
        if (!cancelled) stopWatching = keepConnectedWhileActive();
      });
    return () => {
      cancelled = true;
      stopWatching?.();
    };
  }, [token, isStaff]);

  // Keep Android AudioManager in MODE_IN_COMMUNICATION for the call lifecycle
  // and update incoming/ongoing system notifications with employee/CRM caller name.
  const labelled = useRef(new Set<string>());
  useEffect(() => {
    let stateSub: { unsubscribe: () => void } | null = null;

    const sub = voipClient.activeCall$.subscribe((call) => {
      stateSub?.unsubscribe();
      stateSub = null;

      if (!call) {
        NativeModules.VoicePnBridge?.setCommunicationAudioEnabled?.(false).catch(() => undefined);
        return;
      }

      if (call.isIncoming && !labelled.current.has(call.callId)) {
        labelled.current.add(call.callId);
        labelIncomingCall(call, tokenRef.current, employeesRef.current).catch((e) =>
          console.warn('[voip-android] Could not label incoming call', e),
        );
      }

      stateSub = call.callState$.subscribe((st) => {
        if (st === TelnyxCallState.ACTIVE) {
          NativeModules.VoicePnBridge?.setCommunicationAudioEnabled?.(true).catch(() => undefined);
          if (call.isIncoming) {
            labelIncomingCall(call, tokenRef.current, employeesRef.current).catch(() => undefined);
          }
        }
      });
    });

    return () => {
      sub.unsubscribe();
      stateSub?.unsubscribe();
    };
  }, []);

  return (
    <TelnyxVoiceApp voipClient={voipClient} debug={__DEV__}>
      {children}
    </TelnyxVoiceApp>
  );
}
