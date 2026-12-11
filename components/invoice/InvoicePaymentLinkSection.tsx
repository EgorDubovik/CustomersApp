import React from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import { useToast } from '@/context/ToastContext';
import { palette, styles } from '../appointment/styles';
import { SectionCard } from '../appointment/tabs/shared';

interface Props {
  remainingBalance: number;
  squareConnected: boolean;
  paymentLink: string | null;
  linkAmountCents: number | null;
  generating: boolean;
  deleting: boolean;
  isDark: boolean;
  onGenerate: (forceRegenerate?: boolean) => void;
  onDelete: () => void;
  onManualChange: (value: string) => void;
}

export default function InvoicePaymentLinkSection({
  remainingBalance,
  squareConnected,
  paymentLink,
  linkAmountCents,
  generating,
  deleting,
  isDark,
  onGenerate,
  onDelete,
  onManualChange,
}: Props) {
  const c = isDark ? palette.dark : palette.light;
  const { showToast } = useToast();

  const currentBalanceCents = Math.round(Number(remainingBalance || 0) * 100);
  const hasOutstandingBalance = currentBalanceCents > 0;
  const amountMismatch =
    Boolean(paymentLink) &&
    linkAmountCents !== null &&
    hasOutstandingBalance &&
    linkAmountCents !== currentBalanceCents;

  const handleCopy = async () => {
    if (!paymentLink) return;
    try {
      await Clipboard.setStringAsync(paymentLink);
      showToast({ message: 'Payment link copied', type: 'success' });
    } catch {
      showToast({ message: 'Failed to copy payment link', type: 'error' });
    }
  };

  const handleOpenLink = async () => {
    if (!paymentLink) return;
    try {
      await Linking.openURL(paymentLink);
    } catch {
      Alert.alert('Error', 'Could not open payment link.');
    }
  };

  return (
    <SectionCard
      title="Payment Link"
      icon={{ ios: 'link', android: 'link', web: 'link' }}
      iconColor={c.primary}
      iconBg={c.primaryMuted}
      c={c}
      right={`Remaining: $${Number(remainingBalance || 0).toFixed(2)}`}
    >
      {!squareConnected ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={paymentLink || ''}
              onChangeText={onManualChange}
              placeholder="https://... (optional payment link)"
              placeholderTextColor={c.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[
                styles.formInput,
                {
                  flex: 1,
                  backgroundColor: c.inputBg,
                  borderColor: c.cardBorder,
                  color: c.text,
                },
              ]}
            />
            {Boolean(paymentLink) && (
              <Pressable
                onPress={() => onManualChange('')}
                hitSlop={8}
                style={({ pressed }) => [
                  {
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: c.inputBg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={14} tintColor={c.textMuted} />
              </Pressable>
            )}
          </View>
          <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 16 }}>
            Square is not connected. Connect Square in web Settings → Payments to generate payment links automatically.
          </Text>
        </View>
      ) : !hasOutstandingBalance ? (
        <View
          style={{
            borderRadius: 12,
            padding: 12,
            backgroundColor: c.successMuted,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.success }}>
            No remaining balance ($0.00). A payment link is not needed.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {amountMismatch && linkAmountCents !== null && (
            <View
              style={{
                borderRadius: 10,
                padding: 10,
                backgroundColor: c.warningMuted,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: c.warning, lineHeight: 17 }}>
                Existing link was created for ${(linkAmountCents / 100).toFixed(2)}, while the current balance is $
                {Number(remainingBalance).toFixed(2)}. Regenerate to match the updated balance.
              </Text>
            </View>
          )}

          {paymentLink ? (
            <>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: c.cardBorder,
                  backgroundColor: c.inputBg,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Pressable onPress={handleOpenLink} style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: c.primary }}>
                    {paymentLink}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={handleCopy}
                  hitSlop={6}
                  style={({ pressed }) => [
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: c.primaryMuted,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <SymbolView name={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }} size={13} tintColor={c.primary} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: c.primary }}>Copy</Text>
                </Pressable>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => onGenerate(true)}
                  disabled={generating || deleting}
                  style={({ pressed }) => [
                    {
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 10,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: c.primary,
                      backgroundColor: c.primaryMuted,
                      opacity: generating || deleting ? 0.6 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  {generating ? (
                    <ActivityIndicator size="small" color={c.primary} />
                  ) : (
                    <SymbolView name={{ ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' }} size={13} tintColor={c.primary} />
                  )}
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.primary }}>
                    Regenerate (${Number(remainingBalance).toFixed(2)})
                  </Text>
                </Pressable>

                <Pressable
                  onPress={onDelete}
                  disabled={generating || deleting}
                  style={({ pressed }) => [
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: c.danger,
                      backgroundColor: c.dangerMuted,
                      opacity: generating || deleting ? 0.6 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={c.danger} />
                  ) : (
                    <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} size={14} tintColor={c.danger} />
                  )}
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.danger }}>Delete</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <Pressable
              onPress={() => onGenerate(false)}
              disabled={generating || deleting}
              style={({ pressed }) => [
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingVertical: 12,
                  borderRadius: 12,
                  backgroundColor: c.primary,
                  opacity: generating || deleting ? 0.7 : pressed ? 0.85 : 1,
                },
              ]}
            >
              {generating ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <SymbolView name={{ ios: 'link.badge.plus', android: 'add_link', web: 'add_link' }} size={15} tintColor="#fff" />
              )}
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>
                Create payment link (${Number(remainingBalance).toFixed(2)})
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </SectionCard>
  );
}
