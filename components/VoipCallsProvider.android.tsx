import { TelnyxVoiceApp } from '@telnyx/react-voice-commons-sdk';
import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { keepConnectedWhileActive, startVoipCalls, voipClient } from '../utils/voipCalls.android';

export function VoipCallsProvider({ children }: { children: React.ReactNode }) {
  const { token, isStaff } = useAuth();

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

  return (
    <TelnyxVoiceApp voipClient={voipClient} debug={__DEV__}>
      {children}
    </TelnyxVoiceApp>
  );
}
