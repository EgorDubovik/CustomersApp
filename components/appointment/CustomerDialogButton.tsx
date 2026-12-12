import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getCustomerPhone, getLastSmsIfNewer } from '@/components/calls/helpers';
import { IConversation } from '@/components/calls/types';
import { palette } from './styles';

interface CustomerDialogButtonProps {
  customerPhone?: string | null;
  c: typeof palette.light | typeof palette.dark;
}

function getCustomerDigits10(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export default function CustomerDialogButton({ customerPhone, c }: CustomerDialogButtonProps) {
  const router = useRouter();
  const { token, isStaff, companyPhones } = useAuth();
  const { showToast } = useToast();
  const trimmedPhone = customerPhone?.trim() ?? '';

  const [conversations, setConversations] = useState<IConversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [startingDialog, setStartingDialog] = useState(false);

  useEffect(() => {
    if (!isStaff || !token || !trimmedPhone) {
      setConversations([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const targetDigits = getCustomerDigits10(trimmedPhone);
    const params = new URLSearchParams({ searchPhone: trimmedPhone, per_page: '10' });

    fetch(`${API_URL}/calls?${params}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((body) => {
        if (cancelled) return;
        const list: IConversation[] = Array.isArray(body?.data) ? body.data : [];
        const filtered =
          targetDigits.length >= 10
            ? list.filter((conv) => getCustomerDigits10(getCustomerPhone(conv)) === targetDigits)
            : list;
        setConversations(filtered);
      })
      .catch(() => {
        if (!cancelled) setConversations([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isStaff, token, trimmedPhone]);

  const callableNumbers = useMemo(
    () => companyPhones.filter((p) => !!p.provider && p.can_access !== false),
    [companyPhones],
  );

  const defaultFromNumber = useMemo(
    () => callableNumbers.find((p) => p.is_primary) ?? callableNumbers[0] ?? null,
    [callableNumbers],
  );

  if (!isStaff || !token || !trimmedPhone) return null;

  const handleStartDialog = async () => {
    if (!defaultFromNumber || startingDialog) return;
    setStartingDialog(true);
    try {
      const response = await fetch(`${API_URL}/calls/conversation/open`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customer_phone: trimmedPhone,
          company_phone_id: defaultFromNumber.id,
        }),
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (body?.conversation_id) {
        router.push(`/conversation/${body.conversation_id}` as any);
      }
    } catch {
      showToast({ message: 'Failed to open conversation', type: 'error' });
    } finally {
      setStartingDialog(false);
    }
  };

  if (loading) {
    return (
      <View
        style={{
          width: 68,
          height: 26,
          borderRadius: 13,
          backgroundColor: c.inputBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator size="small" color={c.primary} />
      </View>
    );
  }

  if (conversations.length === 0) {
    if (!defaultFromNumber) return null;
    return (
      <Pressable
        onPress={handleStartDialog}
        disabled={startingDialog}
        hitSlop={6}
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: c.divider,
            backgroundColor: c.inputBg,
          },
          (pressed || startingDialog) && { opacity: 0.65 },
        ]}
      >
        {startingDialog ? (
          <ActivityIndicator size="small" color={c.primary} />
        ) : (
          <SymbolView
            name={{ ios: 'message', android: 'chat_bubble_outline', web: 'chat_bubble_outline' }}
            size={12}
            tintColor={c.textSecondary}
          />
        )}
        <Text style={{ fontSize: 12, fontWeight: '600', color: c.textSecondary }}>Dialog</Text>
      </Pressable>
    );
  }

  const latest = conversations[0];
  const totalUnread = conversations.reduce((sum, conv) => sum + (conv.unread_count ?? 0), 0);
  const lastCall = latest.last_call;
  const lastSms = getLastSmsIfNewer(latest);
  const isMissed =
    !lastSms &&
    Boolean(lastCall?.is_missed_call || lastCall?.status === 'no-answer' || lastCall?.voicemail_url);

  const tintColor = isMissed ? c.danger : c.primary;

  return (
    <Pressable
      onPress={() => router.push(`/conversation/${latest.id}` as any)}
      hitSlop={6}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: 999,
          borderWidth: 1,
          backgroundColor: isMissed ? c.dangerMuted : c.primaryMuted,
          borderColor: isMissed ? 'rgba(239,68,68,0.35)' : 'rgba(99,102,241,0.30)',
        },
        pressed && { opacity: 0.7 },
      ]}
    >
      <SymbolView
        name={
          isMissed
            ? { ios: 'phone.down.fill', android: 'phone_missed', web: 'phone_missed' }
            : { ios: 'message.fill', android: 'sms', web: 'sms' }
        }
        size={12}
        tintColor={tintColor}
      />
      <Text style={{ fontSize: 12, fontWeight: '700', color: tintColor }}>Dialog</Text>
      {totalUnread > 0 && (
        <View
          style={{
            minWidth: 17,
            height: 17,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: c.danger,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: '800', color: '#fff' }}>
            {totalUnread > 99 ? '99+' : totalUnread}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
