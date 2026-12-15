import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, NativeModules, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TelnyxCallState, VoicePnBridge, type Call } from '@telnyx/react-voice-commons-sdk';
import { API_URL } from '@/constants/Config';
import { CompanyPhone, useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useColorScheme } from '@/components/useColorScheme';
import { callsPalette } from '@/components/calls/styles';
import { formatClock, getEmployeeByPhone } from '@/components/calls/helpers';
import { customerNumberOf, findCustomerName, formatPhoneForDisplay } from '@/utils/callerLabel.android';
import { ensureMicrophonePermission } from '@/utils/voipCalls.android';
import { useActiveCall, useCallSeconds } from '@/hooks/useActiveCall.android';

const DTMF_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const CONVERSATION_LOOKUP_ATTEMPTS = 4;
const CONVERSATION_LOOKUP_DELAY_MS = 1200;

const last10 = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);

function companyNumberOf(call: Call): string | null {
  return call.inviteCustomHeaders?.find((h) => h.name.toLowerCase() === 'x-company-number')?.value ?? null;
}

function statusText(call: Call | null, state: TelnyxCallState | null, seconds: number): string {
  switch (state) {
    case TelnyxCallState.ACTIVE:
      return formatClock(seconds);
    case TelnyxCallState.HELD:
      return 'On hold';
    case TelnyxCallState.CONNECTING:
      return 'Connecting…';
    case TelnyxCallState.ENDED:
    case TelnyxCallState.FAILED:
      return 'Call ended';
    case TelnyxCallState.RINGING:
      return call?.isIncoming ? 'Incoming call…' : 'Calling…';
    default:
      return 'Calling…';
  }
}

export default function ActiveCallView({ fromPhoneId }: { fromPhoneId?: number }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token, companyPhones, companyEmployees } = useAuth();
  const { showToast } = useToast();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

  const { call, state: liveState } = useActiveCall();
  const seconds = useCallSeconds(call, liveState);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [dtmf, setDtmf] = useState('');
  const [name, setName] = useState<string | null>(null);
  const hadCall = useRef(!!call);
  if (call) hadCall.current = true;
  const state = !call && hadCall.current ? TelnyxCallState.ENDED : liveState;

  useEffect(() => {
    if (call || !hadCall.current) return;
    const t = setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/calls' as any)), 1000);
    return () => clearTimeout(t);
  }, [call, router]);

  useEffect(() => {
    if (!call) return;
    const sub = call.isMuted$.subscribe(setMuted);
    return () => sub.unsubscribe();
  }, [call]);

  useEffect(() => {
    VoicePnBridge.isSpeakerEnabled().then(setSpeaker).catch(() => {});
  }, []);

  const number = call ? (call.isIncoming ? customerNumberOf(call) : call.destination) : null;
  const employee = number ? getEmployeeByPhone(number, companyEmployees) : null;

  useEffect(() => {
    if (employee) {
      setName(null);
      return;
    }
    if (!number || !token) return;
    let cancelled = false;
    findCustomerName(number, token).then((n) => !cancelled && setName(n));
    return () => {
      cancelled = true;
    };
  }, [employee, number, token]);

  const headerLine = call?.isIncoming ? last10(companyNumberOf(call)) : '';
  const fromPhone: CompanyPhone | undefined =
    companyPhones.find((p) => p.id === fromPhoneId) ?? (headerLine ? companyPhones.find((p) => last10(p.phone) === headerLine) : undefined);
  const ended = state === TelnyxCallState.ENDED || state === TelnyxCallState.FAILED;
  const isIncomingRinging = !!call?.isIncoming && state === TelnyxCallState.RINGING;

  const telnyxCall = call?.telnyxCall as any;
  const callerLegId = call?.inviteCustomHeaders?.find((h) => h.name.toLowerCase() === 'x-caller-leg-id')?.value ?? null;
  const callControlId: string | null = telnyxCall?.telnyxCallControlId ?? (call?.isIncoming ? callerLegId : null);
  const canRecord = !!callControlId && state === TelnyxCallState.ACTIVE;

  const autoRecord = !!fromPhone?.auto_record_calls;
  const [recording, setRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  useEffect(() => {
    if (canRecord) setRecording(autoRecord);
  }, [autoRecord, canRecord]);

  const toggleRecording = async () => {
    if (!canRecord || !token || recordingBusy) return;
    const next = !recording;
    setRecordingBusy(true);
    try {
      const response = await fetch(`${API_URL}/telephony/recording/${next ? 'start' : 'stop'}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ callControlId }),
      });
      if (!response.ok) throw new Error();
      setRecording(next);
      showToast({ message: next ? 'Recording started' : 'Recording stopped', type: 'success' });
    } catch {
      showToast({ message: 'Failed to toggle recording', type: 'error' });
    } finally {
      setRecordingBusy(false);
    }
  };

  const [openingConversation, setOpeningConversation] = useState(false);
  const openConversation = async () => {
    if (openingConversation || !token) return;
    if (!number || !fromPhone) {
      showToast({ message: 'Cannot open conversation: phone number is missing', type: 'error' });
      return;
    }
    setOpeningConversation(true);
    try {
      const query = `customer_phone=${encodeURIComponent(number)}&company_phone=${encodeURIComponent(fromPhone.phone)}`;
      for (let attempt = 0; attempt < CONVERSATION_LOOKUP_ATTEMPTS; attempt++) {
        const response = await fetch(`${API_URL}/calls/conversation/lookup?${query}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
        if (response.ok) {
          const body = await response.json();
          if (body?.conversation_id) {
            if (router.canDismiss()) router.dismissAll();
            router.navigate('/(tabs)/calls' as any);
            router.push(`/conversation/${body.conversation_id}` as any);
            return;
          }
        } else if (response.status !== 404) {
          throw new Error();
        }
        if (attempt < CONVERSATION_LOOKUP_ATTEMPTS - 1) await new Promise((r) => setTimeout(r, CONVERSATION_LOOKUP_DELAY_MS));
      }
      showToast({ message: 'This call is still being registered. Try again in a few seconds.', type: 'error' });
    } catch {
      showToast({ message: 'Failed to open conversation', type: 'error' });
    } finally {
      setOpeningConversation(false);
    }
  };

  const toggleSpeaker = async () => {
    const next = !speaker;
    setSpeaker(next);
    await VoicePnBridge.setSpeakerEnabled(next).catch(() => false);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const actual = await VoicePnBridge.isSpeakerEnabled().catch(() => next);
    setSpeaker(actual);
  };

  const handleAnswer = async () => {
    if (!call) return;
    await ensureMicrophonePermission();
    await NativeModules.VoicePnBridge?.setCommunicationAudioEnabled?.(true).catch(() => undefined);
    call.answer().catch(() => {});
  };

  const leaveToApp = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/calls' as any));

  const openSchedule = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate('/(tabs)' as any);
  };

  const sendDtmf = (key: string) => {
    setDtmf((prev) => (prev + key).slice(-20));
    call?.dtmf(key).catch(() => {});
  };

  const control = (
    icon: string,
    label: string,
    active: boolean,
    onPress: () => void,
    androidIcon: string,
    opts: { disabled?: boolean; busy?: boolean; activeColor?: string } = {},
  ) => {
    const disabled = !call || ended || !!opts.disabled;
    const activeBg = opts.activeColor ?? c.text;
    return (
      <View style={{ alignItems: 'center', gap: 8, width: 90 }}>
        <Pressable
          onPress={onPress}
          disabled={disabled || opts.busy}
          style={({ pressed }) => [
            { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? activeBg : c.card, opacity: disabled ? 0.4 : 1 },
            pressed && { opacity: 0.7 },
          ]}
        >
          {opts.busy ? (
            <ActivityIndicator color={active ? '#fff' : c.text} />
          ) : (
            <SymbolView
              name={{ ios: icon as any, android: androidIcon as any, web: androidIcon as any }}
              size={26}
              tintColor={active ? (opts.activeColor ? '#fff' : c.bg) : c.text}
            />
          )}
        </Pressable>
        <Text style={{ color: c.textMuted, fontSize: 12 }}>{label}</Text>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 30, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 16, marginBottom: 24 }}>
        <Pressable
          onPress={leaveToApp}
          hitSlop={10}
          accessibilityLabel="Back to app"
          style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card }, pressed && { opacity: 0.6 }]}
        >
          <SymbolView name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={18} tintColor={c.text} />
        </Pressable>
        <Pressable
          onPress={openSchedule}
          hitSlop={10}
          style={({ pressed }) => [
            { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: c.card },
            pressed && { opacity: 0.6 },
          ]}
        >
          <SymbolView name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }} size={16} tintColor={c.text} />
          <Text style={{ color: c.text, fontWeight: '600' }}>Schedule</Text>
        </Pressable>
      </View>

      <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: 24 }}>
        {employee ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: employee.color || c.primary }} />
              <Text style={{ fontSize: 30, fontWeight: '600', color: employee.color || c.text, textAlign: 'center' }} numberOfLines={2}>
                {employee.name}
              </Text>
            </View>
            {number ? <Text style={{ fontSize: 16, color: c.textMuted }}>{formatPhoneForDisplay(number)}</Text> : null}
          </>
        ) : (
          <>
            <Text style={{ fontSize: 30, fontWeight: '600', color: c.text, textAlign: 'center' }} numberOfLines={2}>
              {name || (number ? formatPhoneForDisplay(number) : '')}
            </Text>
            {name && number ? <Text style={{ fontSize: 16, color: c.textMuted }}>{formatPhoneForDisplay(number)}</Text> : null}
          </>
        )}
        <Text style={{ fontSize: 18, color: c.textSecondary, marginTop: 6, fontVariant: ['tabular-nums'] }}>{statusText(call, state, seconds)}</Text>
        {fromPhone && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: fromPhone.color || c.success }} />
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{fromPhone.description || formatPhoneForDisplay(fromPhone.phone)}</Text>
          </View>
        )}
      </View>

      <View style={{ flex: 1, justifyContent: 'center', width: '100%' }}>
        {!isIncomingRinging &&
          (showKeypad ? (
            <View style={{ alignItems: 'center' }}>
              <Text style={{ color: c.text, fontSize: 24, height: 32, marginBottom: 8 }}>{dtmf}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 270, rowGap: 12 }}>
                {DTMF_KEYS.map((k) => (
                  <View key={k} style={{ width: 90, alignItems: 'center' }}>
                    <Pressable
                      onPress={() => sendDtmf(k)}
                      style={({ pressed }) => [{ width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.inputBg : c.card }]}
                    >
                      <Text style={{ fontSize: 28, fontWeight: '300', color: c.text }}>{k}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View style={{ gap: 22 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
                {control(muted ? 'mic.slash.fill' : 'mic.slash', 'Mute', muted, () => call?.toggleMute().catch(() => {}), 'mic_off')}
                {control('speaker.wave.2.fill', 'Speaker', speaker, toggleSpeaker, 'volume_up')}
                {control('circle.grid.3x3.fill', 'Keypad', false, () => setShowKeypad(true), 'dialpad')}
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
                {control('record.circle', recording ? 'Recording' : 'Record', recording, toggleRecording, 'fiber_manual_record', {
                  disabled: !canRecord,
                  busy: recordingBusy,
                  activeColor: c.danger,
                })}
                {control('bubble.left.and.bubble.right.fill', 'Conversation', false, openConversation, 'forum', {
                  disabled: !fromPhone || !number,
                  busy: openingConversation,
                })}
              </View>
            </View>
          ))}
      </View>

      {/* ─── Answer / Decline (incoming ringing) OR End call ─── */}
      {isIncomingRinging ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', width: '100%', paddingHorizontal: 24 }}>
          <Pressable
            onPress={() => call?.hangup().catch(() => {})}
            style={({ pressed }) => [
              { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EF4444' },
              pressed && { transform: [{ scale: 0.95 }] },
            ]}
          >
            <SymbolView name={{ ios: 'phone.down.fill', android: 'call_end', web: 'call_end' }} size={32} tintColor="#fff" />
          </Pressable>
          <Pressable
            onPress={handleAnswer}
            style={({ pressed }) => [
              { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: '#22C55E' },
              pressed && { transform: [{ scale: 0.95 }] },
            ]}
          >
            <SymbolView name={{ ios: 'phone.fill', android: 'call', web: 'call' }} size={32} tintColor="#fff" />
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
          <Pressable
            onPress={() => (call && !ended ? call.hangup().catch(() => {}) : router.back())}
            style={({ pressed }) => [
              { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EF4444' },
              pressed && { transform: [{ scale: 0.95 }] },
            ]}
          >
            <SymbolView name={{ ios: 'phone.down.fill', android: 'call_end', web: 'call_end' }} size={32} tintColor="#fff" />
          </Pressable>
          {showKeypad && (
            <Pressable onPress={() => setShowKeypad(false)} hitSlop={10} style={{ position: 'absolute', right: 48 }}>
              <Text style={{ color: c.text, fontSize: 16 }}>Hide</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
