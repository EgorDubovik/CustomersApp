import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { palette, styles } from '@/components/appointment/styles';
import { AddRowButton, SectionCard } from '@/components/appointment/tabs/shared';
import InvoicePaymentLinkSection from '@/components/invoice/InvoicePaymentLinkSection';
import InvoicePhotosSection from '@/components/invoice/InvoicePhotosSection';
import { IInvoiceAddress, IInvoicePhoto, IInvoicePreviewResponse } from '@/components/invoice/types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 10;

export default function SendInvoiceScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const { showToast } = useToast();
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? palette.dark : palette.light;

  const [preview, setPreview] = useState<IInvoicePreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [recipients, setRecipients] = useState<string[]>(['']);
  const [billToAddressId, setBillToAddressId] = useState<number | null>(null);
  const [selectedImageIds, setSelectedImageIds] = useState<number[]>([]);
  const [paymentLink, setPaymentLink] = useState('');
  const [squarePaymentLinkId, setSquarePaymentLinkId] = useState<string | null>(null);
  const [squareOrderId, setSquareOrderId] = useState<string | null>(null);
  const [linkAmountCents, setLinkAmountCents] = useState<number | null>(null);

  const [generatingLink, setGeneratingLink] = useState(false);
  const [deletingLink, setDeletingLink] = useState(false);
  const [sending, setSending] = useState(false);

  const fetchPreview = useCallback(async () => {
    if (!jobId || !token) return;
    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch(`${API_URL}/invoices/create/${jobId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        let message = `Server returned status ${response.status}`;
        try {
          const data = await response.json();
          if (data?.message) message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
        } catch {}
        throw new Error(message);
      }
      const data: IInvoicePreviewResponse = await response.json();
      setPreview(data);

      const initialRecipients = data.recipients?.length
        ? data.recipients
        : data.email
          ? [data.email]
          : [''];
      setRecipients(initialRecipients);
      setBillToAddressId(data.bill_to_address_id ?? null);
      setPaymentLink(data.payment_link || '');
      setSquarePaymentLinkId(data.square_payment_link_id ?? null);
      setSquareOrderId(data.square_order_id ?? null);
      setLinkAmountCents(data.square_payment_link_amount_cents ?? null);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load invoice preview.');
    } finally {
      setLoading(false);
    }
  }, [jobId, token]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  const normalizedEmails = useMemo(() => {
    const cleaned = recipients
      .map((r) => r.trim().toLowerCase())
      .filter(Boolean);
    return Array.from(new Set(cleaned));
  }, [recipients]);

  const invalidEmails = useMemo(
    () => normalizedEmails.filter((email) => !EMAIL_RE.test(email)),
    [normalizedEmails],
  );

  const billingAddresses: IInvoiceAddress[] = useMemo(() => {
    if (!preview) return [];
    if (preview.customer_addresses?.length) return preview.customer_addresses;
    const fallback = preview.job_address || preview.job?.address;
    return fallback ? [fallback] : [];
  }, [preview]);

  const jobAddress = preview?.job_address || preview?.job?.address || null;
  const activeServices = (preview?.job?.services || []).filter((s) => s.is_active !== false);
  const materials = preview?.job?.materials || [];
  const photos = preview?.job?.images || [];
  const remainingBalance = Number(preview?.job?.remainingBalance ?? 0);
  const totalAmount = Number(preview?.job?.totalAmount ?? 0);
  const taxTotal = Number(preview?.job?.taxTotal ?? 0);
  const discountAmount = Number(preview?.job?.discountAmount ?? 0);

  const canSend = normalizedEmails.length > 0 && invalidEmails.length === 0 && !sending && !generatingLink && !deletingLink;

  const updateRecipient = (index: number, value: string) => {
    setRecipients((prev) => prev.map((item, i) => (i === index ? value : item)));
  };

  const addRecipientField = () => {
    if (recipients.length >= MAX_RECIPIENTS) return;
    setRecipients((prev) => [...prev, '']);
  };

  const removeRecipientField = (index: number) => {
    setRecipients((prev) => (prev.length <= 1 ? [''] : prev.filter((_, i) => i !== index)));
  };

  const togglePhoto = (photoId: number) => {
    setSelectedImageIds((prev) =>
      prev.includes(photoId) ? prev.filter((id) => id !== photoId) : [...prev, photoId],
    );
  };

  const handlePhotoUploaded = (image: IInvoicePhoto) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const existing = prev.job.images || [];
      if (existing.some((img) => img.id === image.id)) return prev;
      return {
        ...prev,
        job: {
          ...prev.job,
          images: [...existing, image],
        },
      };
    });
    setSelectedImageIds((prev) => (prev.includes(image.id) ? prev : [...prev, image.id]));
  };

  const handleGeneratePaymentLink = async (forceRegenerate = false) => {
    if (!jobId || !token) return;
    setGeneratingLink(true);
    try {
      const response = await fetch(`${API_URL}/invoices/job/${jobId}/payment-link`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ forceRegenerate }),
      });
      if (!response.ok) {
        let message = `Failed to create payment link (${response.status})`;
        try {
          const data = await response.json();
          if (data?.message) message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
        } catch {}
        throw new Error(message);
      }
      const data = await response.json();
      setPaymentLink(data?.url || '');
      setSquarePaymentLinkId(data?.square_payment_link_id || null);
      setSquareOrderId(data?.square_order_id || null);
      setLinkAmountCents(data?.amount_cents ?? null);
      showToast({ message: forceRegenerate ? 'Payment link regenerated' : 'Payment link created', type: 'success' });
    } catch (err: any) {
      Alert.alert('Payment Link Error', err?.message || 'Could not create Square payment link.');
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleDeletePaymentLink = async () => {
    if (!jobId || !token) return;
    setDeletingLink(true);
    try {
      const response = await fetch(`${API_URL}/invoices/job/${jobId}/payment-link`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        let message = `Failed to delete payment link (${response.status})`;
        try {
          const data = await response.json();
          if (data?.message) message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
        } catch {}
        throw new Error(message);
      }
      setPaymentLink('');
      setSquarePaymentLinkId(null);
      setSquareOrderId(null);
      setLinkAmountCents(null);
      showToast({ message: 'Payment link removed', type: 'success' });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not delete payment link.');
    } finally {
      setDeletingLink(false);
    }
  };

  const handleManualPaymentLinkChange = (value: string) => {
    setPaymentLink(value);
    setSquarePaymentLinkId(null);
    setSquareOrderId(null);
    setLinkAmountCents(null);
  };

  const handleSendInvoice = async () => {
    if (!canSend || !jobId || !token) return;
    setSending(true);
    try {
      const response = await fetch(`${API_URL}/invoices/send/${jobId}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          emails: normalizedEmails,
          imageIds: selectedImageIds,
          bill_to_address_id: billToAddressId ?? undefined,
          payment_link: paymentLink.trim() || undefined,
          square_payment_link_id: squarePaymentLinkId || undefined,
          square_order_id: squareOrderId || undefined,
        }),
      });
      if (!response.ok) {
        let message = `Server returned status ${response.status}`;
        try {
          const data = await response.json();
          if (data?.message) message = Array.isArray(data.message) ? data.message.join('\n') : data.message;
        } catch {}
        throw new Error(message);
      }
      showToast({ message: 'Invoice sent', type: 'success' });
      router.back();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to send invoice.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title: `Send Invoice #J${jobId}`,
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: isDark ? '#0F172A' : '#FFFFFF' },
          headerTintColor: c.text,
        }}
      />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.primary} />
          <Text style={{ marginTop: 12, fontSize: 14, color: c.textMuted }}>Loading invoice preview...</Text>
        </View>
      ) : loadError || !preview ? (
        <View style={[styles.center, { padding: 24, gap: 12 }]}>
          <SymbolView name={{ ios: 'exclamationmark.triangle.fill', android: 'error', web: 'error' }} size={36} tintColor={c.danger} />
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.text, textAlign: 'center' }}>
            {loadError || 'Unable to load invoice preview.'}
          </Text>
          <Pressable
            onPress={fetchPreview}
            style={({ pressed }) => [
              {
                paddingHorizontal: 20,
                paddingVertical: 10,
                borderRadius: 10,
                backgroundColor: c.primary,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
        >
          <ScrollView
            contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Summary */}
            <SectionCard
              title="Invoice Summary"
              icon={{ ios: 'doc.text.fill', android: 'description', web: 'description' }}
              iconColor={c.warning}
              iconBg={c.warningMuted}
              c={c}
            >
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: c.text }}>
                  {preview.job?.customer?.name || 'Customer'}
                </Text>
                {preview.job?.customer?.phone ? (
                  <Text style={{ fontSize: 13, color: c.textSecondary }}>{preview.job.customer.phone}</Text>
                ) : null}
                {jobAddress?.full ? (
                  <Text style={{ fontSize: 12, color: c.textMuted, marginTop: 2 }}>
                    Service at: {jobAddress.full}
                  </Text>
                ) : null}
              </View>

              {(activeServices.length > 0 || materials.length > 0) && (
                <View style={{ gap: 6, marginTop: 6 }}>
                  <View style={[styles.divider, { backgroundColor: c.divider }]} />
                  {activeServices.map((svc, idx) => (
                    <View key={`svc-${svc.id ?? idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ flex: 1, fontSize: 13, color: c.textSecondary }} numberOfLines={2}>
                        {svc.title || svc.name || 'Service'}
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>
                        ${Number(svc.price || 0).toFixed(2)}
                      </Text>
                    </View>
                  ))}
                  {materials.map((mat, idx) => (
                    <View key={`mat-${mat.id ?? idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ flex: 1, fontSize: 13, color: c.textSecondary }} numberOfLines={2}>
                        {mat.title} (×{mat.quantity || 1})
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>
                        ${(Number(mat.price || 0) * Number(mat.quantity || 1)).toFixed(2)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              <View style={[styles.divider, { backgroundColor: c.divider, marginVertical: 4 }]} />

              <View style={{ gap: 4 }}>
                {discountAmount > 0 && (
                  <View style={styles.totalRow}>
                    <Text style={{ fontSize: 13, color: c.warning }}>Discount</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.warning }}>-${discountAmount.toFixed(2)}</Text>
                  </View>
                )}
                {taxTotal > 0 && (
                  <View style={styles.totalRow}>
                    <Text style={{ fontSize: 13, color: c.textMuted }}>Tax</Text>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>${taxTotal.toFixed(2)}</Text>
                  </View>
                )}
                <View style={styles.totalRow}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.text }}>Total</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: c.text }}>${totalAmount.toFixed(2)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.text }}>Balance Due</Text>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: remainingBalance > 0 ? c.danger : c.success }}>
                    ${remainingBalance.toFixed(2)}
                  </Text>
                </View>
              </View>
            </SectionCard>

            {/* 2. Send To (Multiple emails) */}
            <SectionCard
              title="Send Invoice To"
              icon={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
              iconColor={c.primary}
              iconBg={c.primaryMuted}
              c={c}
              right={`${normalizedEmails.length} email${normalizedEmails.length === 1 ? '' : 's'}`}
            >
              <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 16 }}>
                Customer's email is filled in by default. Add extra addresses to send to multiple recipients.
              </Text>

              <View style={{ gap: 8 }}>
                {recipients.map((value, idx) => {
                  const trimmed = value.trim();
                  const isBad = trimmed.length > 0 && !EMAIL_RE.test(trimmed);
                  return (
                    <View key={`recipient-${idx}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TextInput
                        value={value}
                        onChangeText={(text) => updateRecipient(idx, text)}
                        placeholder={idx === 0 ? 'customer@email.com' : 'additional@email.com'}
                        placeholderTextColor={c.textMuted}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={[
                          styles.formInput,
                          {
                            flex: 1,
                            backgroundColor: c.inputBg,
                            borderColor: isBad ? c.danger : c.cardBorder,
                            color: c.text,
                          },
                        ]}
                      />
                      {recipients.length > 1 && (
                        <Pressable
                          onPress={() => removeRecipientField(idx)}
                          hitSlop={8}
                          style={({ pressed }) => [
                            {
                              width: 36,
                              height: 36,
                              borderRadius: 10,
                              backgroundColor: c.dangerMuted,
                              alignItems: 'center',
                              justifyContent: 'center',
                            },
                            pressed && { opacity: 0.7 },
                          ]}
                        >
                          <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={13} tintColor={c.danger} />
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>

              {invalidEmails.length > 0 ? (
                <Text style={{ fontSize: 12, color: c.danger }}>
                  Invalid email: {invalidEmails.join(', ')}
                </Text>
              ) : normalizedEmails.length === 0 ? (
                <Text style={{ fontSize: 12, color: c.danger }}>
                  Enter at least one valid email address.
                </Text>
              ) : null}

              {recipients.length < MAX_RECIPIENTS && (
                <AddRowButton label="Add email" onPress={addRecipientField} c={c} />
              )}
            </SectionCard>

            {/* 3. Bill To Address */}
            <SectionCard
              title="Bill To Address"
              icon={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }}
              iconColor={c.success}
              iconBg={c.successMuted}
              c={c}
            >
              {billingAddresses.length > 0 ? (
                <View style={{ gap: 8 }}>
                  {billingAddresses.map((address) => {
                    const selected = (billToAddressId ?? jobAddress?.id) === address.id;
                    const isJobAddr = jobAddress?.id === address.id;
                    return (
                      <Pressable
                        key={address.id}
                        onPress={() => setBillToAddressId(address.id)}
                        style={({ pressed }) => [
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            padding: 12,
                            borderRadius: 12,
                            borderWidth: 1.5,
                            borderColor: selected ? c.primary : c.cardBorder,
                            backgroundColor: selected ? c.primaryMuted : c.inputBg,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 10,
                            borderWidth: 2,
                            borderColor: selected ? c.primary : c.textMuted,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {selected && (
                            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} />
                          )}
                        </View>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>{address.full}</Text>
                          {isJobAddr && (
                            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: c.primaryMuted }}>
                              <Text style={{ fontSize: 10, fontWeight: '700', color: c.primary }}>Job address</Text>
                            </View>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={{ fontSize: 13, color: c.textMuted, fontStyle: 'italic' }}>
                  This customer has no saved addresses.
                </Text>
              )}
            </SectionCard>

            {/* 4. Payment Link (Square or Manual fallback) */}
            <InvoicePaymentLinkSection
              remainingBalance={remainingBalance}
              squareConnected={Boolean(preview.square_connected)}
              paymentLink={paymentLink || null}
              linkAmountCents={linkAmountCents}
              generating={generatingLink}
              deleting={deletingLink}
              isDark={isDark}
              onGenerate={handleGeneratePaymentLink}
              onDelete={handleDeletePaymentLink}
              onManualChange={handleManualPaymentLinkChange}
            />

            {/* 5. Attach Photos */}
            <InvoicePhotosSection
              jobId={Number(jobId)}
              token={token}
              images={photos}
              selectedIds={selectedImageIds}
              isDark={isDark}
              onToggleSelect={togglePhoto}
              onImageUploaded={handlePhotoUploaded}
            />
          </ScrollView>

          {/* Bottom Send Bar */}
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: c.divider,
              backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
              paddingHorizontal: 16,
              paddingTop: 12,
              paddingBottom: Math.max(insets.bottom, 14),
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase' }}>
                Balance Due
              </Text>
              <Text style={{ fontSize: 18, fontWeight: '800', color: remainingBalance > 0 ? c.text : c.success }}>
                ${remainingBalance.toFixed(2)}
              </Text>
            </View>
            <Pressable
              onPress={handleSendInvoice}
              disabled={!canSend}
              style={({ pressed }) => [
                {
                  flex: 1.4,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingVertical: 14,
                  borderRadius: 12,
                  backgroundColor: canSend ? c.primary : c.inputBg,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <SymbolView name={{ ios: 'paperplane.fill', android: 'send', web: 'send' }} size={15} tintColor={canSend ? '#fff' : c.textMuted} />
                  <Text style={{ fontSize: 15, fontWeight: '700', color: canSend ? '#fff' : c.textMuted }}>
                    Send Invoice
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}
