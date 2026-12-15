import { TelnyxConnectionState } from '@telnyx/react-voice-commons-sdk';
import { NativeModules } from 'react-native';
import { ensureMicrophonePermission, voipClient } from './voipCalls.android';

export const outboundCallsSupported = true;

export function toDialableNumber(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+1${digits.slice(-10)}`;
}

export function toCallerId(companyPhone: string): string {
  return `+1${companyPhone.replace(/\D/g, '').slice(-10)}`;
}

export function subscribeToConnection(onChange: (connected: boolean) => void): () => void {
  const subscription = voipClient.connectionState$.subscribe((state) => onChange(state === TelnyxConnectionState.CONNECTED));
  return () => subscription.unsubscribe();
}

export async function placeOutboundCall(destination: string, companyPhone: string, userId: number | undefined): Promise<void> {
  const granted = await ensureMicrophonePermission();
  if (!granted) {
    throw new Error('Microphone permission is required to place calls');
  }
  await NativeModules.VoicePnBridge?.setCommunicationAudioEnabled?.(true).catch(() => undefined);
  await voipClient.newCall(
    toDialableNumber(destination),
    undefined,
    toCallerId(companyPhone),
    userId ? { 'X-Dispatcher-Id': String(userId) } : undefined,
  );
}
