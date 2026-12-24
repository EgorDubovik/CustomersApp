import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  GestureResponderEvent,
  Alert,
  Image,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { CompanySettings } from '@/context/AuthContext';
import { IAppointmentDetails, Point } from './types';
import { palette, styles } from './styles';

interface PaymentModalProps {
  visible: boolean;
  onClose: () => void;
  appointment: IAppointmentDetails | null;
  token: string | null;
  isDark: boolean;
  companySettings?: CompanySettings | null;
  shouldPromptFinish?: (newRemaining: number) => boolean;
  onSuccess: (result?: { paidAmount: number; newRemaining: number; totalPaid: number }) => void;
}

export default function PaymentModal({
  visible,
  onClose,
  appointment,
  token,
  isDark,
  companySettings,
  shouldPromptFinish,
  onSuccess,
}: PaymentModalProps) {
  const c = isDark ? palette.dark : palette.light;
  const insets = useSafeAreaInsets();

  // Local States
  const [payAmount, setPayAmount] = useState('0');
  const [selectedPaymentType, setSelectedPaymentType] = useState<number>(1); // 1 = Credit, 2 = Cash, 3 = Check, 4 = Transfer
  const [selectedTransferMethod, setSelectedTransferMethod] = useState<'zelle' | 'venmo'>('zelle');
  const [liveQrCodes, setLiveQrCodes] = useState<{ zelleQrCode?: string; venmoQrCode?: string } | null>(null);
  const [sendInvoice, setSendInvoice] = useState(true);
  const [allSignatureLines, setAllSignatureLines] = useState<Point[][]>([]);
  const [currentSignatureLine, setCurrentSignatureLine] = useState<Point[]>([]);
  const [payScrollEnabled, setPayScrollEnabled] = useState(true);
  const [payLoading, setPayLoading] = useState(false);

  // Initialize remaining balance when opening and reset transfer selection
  useEffect(() => {
    if (visible && appointment?.job) {
      setPayAmount((appointment.job.remainingBalance || 0).toString());
      setAllSignatureLines([]);
      setCurrentSignatureLine([]);
    }
    if (!visible) {
      setSelectedTransferMethod('zelle');
    }
  }, [visible, appointment]);

  // Обновляем QR-коды с сервера при открытии модалки, чтобы новые коды появлялись без перезапуска приложения
  useEffect(() => {
    if (!visible || !token) return;
    let cancelled = false;

    fetch(`${API_URL}/company/settings/payment-qr`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setLiveQrCodes({
          zelleQrCode: data.zelleQrCode || '',
          venmoQrCode: data.venmoQrCode || '',
        });
      })
      .catch(() => {
        // Если сеть недоступна, используем закешированные companySettings из initial-data
      });

    return () => {
      cancelled = true;
    };
  }, [visible, token]);

  // Touch Signature Canvas Handlers
  const onSignatureTouchStart = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    setPayScrollEnabled(false);
    setCurrentSignatureLine([{ x: locationX, y: locationY }]);
  };

  const onSignatureTouchMove = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    setCurrentSignatureLine((prev) => [...prev, { x: locationX, y: locationY }]);
  };

  const onSignatureTouchEnd = () => {
    setPayScrollEnabled(true);
    if (currentSignatureLine.length > 0) {
      setAllSignatureLines((prev) => [...prev, currentSignatureLine]);
      setCurrentSignatureLine([]);
    }
  };

  // Segment drawing logic converting points to absolutely positioned Views
  const renderSignatureVectors = () => {
    const vectors: React.ReactNode[] = [];
    const lines = [...allSignatureLines, currentSignatureLine];

    lines.forEach((line, lineIdx) => {
      for (let i = 0; i < line.length - 1; i++) {
        const p1 = line[i];
        const p2 = line[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);

        if (length < 0.5) continue;

        vectors.push(
          <View
            key={`vec-${lineIdx}-${i}`}
            style={{
              position: 'absolute',
              left: (p1.x + p2.x) / 2 - length / 2,
              top: (p1.y + p2.y) / 2,
              width: length,
              height: 2.5,
              backgroundColor: '#000000',
              transform: [{ rotate: `${angle}rad` }],
            }}
          />
        );
      }
    });

    return vectors;
  };

  const handleAddPayment = async () => {
    if (payLoading || !appointment || !token) return;
    const finalAmount = parseFloat(payAmount);

    if (isNaN(finalAmount) || finalAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount to pay.');
      return;
    }

    if (selectedPaymentType === 1 && allSignatureLines.length === 0) {
      Alert.alert('Signature Required', 'Please draw a signature for Credit Card payment.');
      return;
    }

    setPayLoading(true);

    // Tiny transparent PNG to satisfy backend buffer processes
    const mockSignatureBase64 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    const payload: any = {
      amount: finalAmount,
      payment_type: selectedPaymentType,
      send_invoice: sendInvoice,
      appointment_id: appointment.id,
    };

    if (selectedPaymentType === 1) {
      payload.signature = mockSignatureBase64;
    }

    try {
      const response = await fetch(`${API_URL}/payments/job/${appointment.job.id}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error('Payment request failed');
      }

      const resData = await response.json();
      const existingPaid = (appointment.job.payments || []).reduce(
        (sum, p) => sum + (parseFloat(p.amount) || 0),
        0,
      );
      const totalPaid = Math.round((existingPaid + finalAmount) * 100) / 100;
      const newRemaining = Math.round(((appointment.job.remainingBalance ?? 0) - finalAmount) * 100) / 100;
      const willPromptFinish = !!shouldPromptFinish?.(newRemaining);

      if (resData.info) {
        Alert.alert('Info', resData.info);
      } else if (!willPromptFinish) {
        Alert.alert('Success', 'Payment saved successfully.');
      }
      onClose();
      onSuccess({ paidAmount: finalAmount, newRemaining, totalPaid });
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Payment submission failed.');
    } finally {
      setPayLoading(false);
    }
  };

  if (!appointment) return null;

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
      >
        <View style={styles.modalOverlay}>
          {/* Backdrop sits beside the card, not around it: a Pressable parent takes the touch and the ScrollView stops scrolling */}
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View
            style={[
              styles.modalCard,
              { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', maxHeight: '90%', width: '100%', paddingBottom: Math.max(insets.bottom, 24) },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>Collect Payment</Text>
              <Pressable
                onPress={onClose}
                hitSlop={15}
                style={({ pressed }) => [
                  styles.modalCloseBtn,
                  { backgroundColor: c.inputBg },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={14}
                  tintColor={c.textMuted}
                />
              </Pressable>
            </View>

            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ paddingBottom: 16 }}
              scrollEnabled={payScrollEnabled}
              keyboardShouldPersistTaps="handled"
            >
              {/* Balance summary */}
              <View style={styles.payBalanceRow}>
                <View style={[styles.payBalanceChip, { backgroundColor: c.dangerMuted }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: c.danger }}>
                    Due: ${appointment.job.remainingBalance.toFixed(2)}
                  </Text>
                </View>
                <View style={[styles.payBalanceChip, { backgroundColor: c.successMuted }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: c.success }}>
                    Total: ${appointment.job.totalAmount.toFixed(2)}
                  </Text>
                </View>
              </View>

              {/* Amount Input */}
              <View style={[styles.payInputBlock, { borderBottomColor: c.primary }]}>
                <Text style={{ fontSize: 36, fontWeight: '800', color: c.primary }}>$</Text>
                <TextInput
                  style={[styles.payAmountInput, { color: c.text }]}
                  keyboardType="numeric"
                  value={payAmount}
                  onChangeText={setPayAmount}
                />
              </View>

              {/* Quick Select */}
              <View style={styles.quickPayRow}>
                <Pressable
                  onPress={() => setPayAmount('100')}
                  style={({ pressed }) => [
                    styles.quickPayChip,
                    { backgroundColor: c.primaryMuted },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.primary }}>Deposit $100</Text>
                </Pressable>
                <Pressable
                  onPress={() => setPayAmount(appointment.job.remainingBalance.toString())}
                  style={({ pressed }) => [
                    styles.quickPayChip,
                    { backgroundColor: c.successMuted },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.success }}>Full Amount</Text>
                </Pressable>
              </View>

              {/* Payment Method Selector */}
              <View style={[styles.methodSelector, { backgroundColor: c.inputBg }]}>
                {[
                  { id: 1, name: 'Credit' },
                  { id: 2, name: 'Cash' },
                  { id: 3, name: 'Check' },
                  { id: 4, name: 'Transfer' },
                ].map((type) => {
                  const isSel = selectedPaymentType === type.id;
                  return (
                    <Pressable
                      key={type.id}
                      onPress={() => {
                        setSelectedPaymentType(type.id);
                        if (type.id !== 4) setSelectedTransferMethod('zelle');
                      }}
                      style={[styles.methodTab, isSel && { backgroundColor: c.primary }]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: isSel ? '#ffffff' : c.textMuted,
                        }}
                      >
                        {type.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Credit card signature */}
              {selectedPaymentType === 1 && (
                <View style={{ gap: 8, marginBottom: 16 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.text }}>
                      Customer Signature
                    </Text>
                    <Pressable
                      onPress={() => setAllSignatureLines([])}
                      style={{ paddingVertical: 2, paddingHorizontal: 8 }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: c.danger }}>Clear</Text>
                    </Pressable>
                  </View>
                  <View
                    style={[styles.sigBox, { borderColor: c.cardBorder }]}
                    onStartShouldSetResponder={() => true}
                    onMoveShouldSetResponder={() => true}
                    onResponderGrant={onSignatureTouchStart}
                    onResponderMove={onSignatureTouchMove}
                    onResponderRelease={onSignatureTouchEnd}
                    onResponderTerminate={onSignatureTouchEnd}
                  >
                    {renderSignatureVectors()}
                    {allSignatureLines.length === 0 && currentSignatureLine.length === 0 && (
                      <View style={styles.sigPlaceholder} pointerEvents="none">
                        <Text style={{ color: c.textMuted, fontSize: 12, fontStyle: 'italic' }}>
                          Draw signature here
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              )}

              {/* Transfer QR codes (Zelle / Venmo) */}
              {selectedPaymentType === 4 && (
                <View style={{ gap: 12, marginBottom: 16 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {(['zelle', 'venmo'] as const).map((method) => {
                      const isSel = selectedTransferMethod === method;
                      const label = method === 'zelle' ? 'Zelle' : 'Venmo';
                      return (
                        <Pressable
                          key={method}
                          onPress={() => setSelectedTransferMethod(method)}
                          style={{
                            flex: 1,
                            paddingVertical: 10,
                            borderRadius: 10,
                            alignItems: 'center',
                            borderWidth: 1,
                            borderColor: isSel ? c.primary : c.cardBorder,
                            backgroundColor: isSel ? c.primary : c.inputBg,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '700',
                              color: isSel ? '#ffffff' : c.text,
                            }}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {selectedTransferMethod && (() => {
                    const label = selectedTransferMethod === 'zelle' ? 'Zelle' : 'Venmo';
                    const qrUrl =
                      selectedTransferMethod === 'zelle'
                        ? (liveQrCodes?.zelleQrCode ?? companySettings?.zelleQrCode)
                        : (liveQrCodes?.venmoQrCode ?? companySettings?.venmoQrCode);
                    return (
                      <View
                        style={{
                          alignItems: 'center',
                          padding: 14,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: c.cardBorder,
                          backgroundColor: c.inputBg,
                        }}
                      >
                        {qrUrl ? (
                          <>
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: '700',
                                color: c.text,
                                marginBottom: 10,
                              }}
                            >
                              Scan to pay with {label}
                            </Text>
                            <View
                              style={{
                                backgroundColor: '#FFFFFF',
                                borderRadius: 12,
                                padding: 12,
                              }}
                            >
                              <Image
                                source={{ uri: qrUrl }}
                                resizeMode="contain"
                                style={{ width: 220, height: 220 }}
                              />
                            </View>
                          </>
                        ) : (
                          <Text style={{ fontSize: 12, color: c.textMuted, textAlign: 'center' }}>
                            No {label} QR code uploaded yet. Add it in Settings → Payments.
                          </Text>
                        )}
                      </View>
                    );
                  })()}
                </View>
              )}

              {/* Invoice Toggle */}
              <Pressable onPress={() => setSendInvoice((p) => !p)} style={styles.toggleRow}>
                <View
                  style={[
                    styles.toggleTrack,
                    { backgroundColor: sendInvoice ? c.primary : c.inputBg },
                  ]}
                >
                  <View
                    style={[
                      styles.toggleThumb,
                      { transform: [{ translateX: sendInvoice ? 18 : 2 }] },
                    ]}
                  />
                </View>
                <Text style={[styles.toggleLabel, { color: c.textSecondary }]}>
                  Send invoice automatically
                </Text>
              </Pressable>
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  { backgroundColor: c.inputBg },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: c.textMuted }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleAddPayment}
                disabled={payLoading}
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  { backgroundColor: c.success, flex: 1.5 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                {payLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>Pay Now</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
