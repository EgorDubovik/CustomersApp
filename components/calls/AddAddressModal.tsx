import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '@/constants/Config';
import { useToast } from '@/context/ToastContext';
import { callsPalette } from './styles';
import { parseUsAddressString } from './bookingAction';
import type { ICustomerAddress } from './types';

interface Props {
  visible: boolean;
  isDark: boolean;
  token: string | null;
  customerId: number | null;
  initialAddress: string;
  onClose: () => void;
  onSaved: (createdAddressId: number | null, updatedAddresses?: ICustomerAddress[]) => void;
}

export default function AddAddressModal({ visible, isDark, token, customerId, initialAddress, onClose, onSaved }: Props) {
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [label, setLabel] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [zip, setZip] = useState('');
  const [line1Error, setLine1Error] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const parsed = parseUsAddressString(initialAddress);
    setLabel('');
    setLine1(parsed.line1 || initialAddress || '');
    setLine2(parsed.line2);
    setCity(parsed.city);
    setStateCode(parsed.state);
    setZip(parsed.zip);
    setLine1Error(false);
  }, [visible, initialAddress]);

  const handleSave = async () => {
    if (!customerId || !token || saving) return;
    if (!line1.trim()) {
      setLine1Error(true);
      return;
    }

    setSaving(true);
    try {
      const r = await fetch(`${API_URL}/customers/${customerId}/address`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          line1: line1.trim(),
          line2: line2.trim(),
          city: city.trim(),
          state: stateCode.trim(),
          zip: zip.trim(),
          label: label.trim(),
        }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
        throw new Error(msg || 'Failed to save address');
      }
      const savedAddresses: ICustomerAddress[] | undefined = Array.isArray(data?.customer?.addresses) ? data.customer.addresses : undefined;
      const createdId = savedAddresses && savedAddresses.length > 0 ? savedAddresses[savedAddresses.length - 1]?.id ?? null : null;
      showToast({ message: 'Address added', type: 'success' });
      onSaved(createdId, savedAddresses);
    } catch (err: any) {
      showToast({ message: err?.message || 'Failed to save address', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = [
    s.input,
    {
      backgroundColor: c.inputBg,
      borderColor: c.cardBorder,
      color: c.text,
    },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, { backgroundColor: c.card, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={[s.header, { borderBottomColor: c.cardBorder }]}>
            <Text style={[s.title, { color: c.text }]}>Add new address</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: c.textMuted }}>Cancel</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={s.field}>
              <Text style={[s.label, { color: c.textMuted }]}>Label (optional)</Text>
              <TextInput
                style={inputStyle}
                value={label}
                onChangeText={setLabel}
                placeholder="Home, Office, Rental…"
                placeholderTextColor={c.textFaint}
                maxLength={100}
              />
            </View>

            <View style={s.field}>
              <Text style={[s.label, { color: line1Error ? c.danger : c.textMuted }]}>Street address *</Text>
              <TextInput
                style={[inputStyle, line1Error && { borderColor: c.danger }]}
                value={line1}
                onChangeText={(v) => {
                  setLine1(v);
                  if (line1Error && v.trim()) setLine1Error(false);
                }}
                placeholder="123 Main St"
                placeholderTextColor={c.textFaint}
              />
              {line1Error && <Text style={{ fontSize: 12, color: c.danger }}>Street address is required</Text>}
            </View>

            <View style={s.field}>
              <Text style={[s.label, { color: c.textMuted }]}>Apt / Suite (optional)</Text>
              <TextInput style={inputStyle} value={line2} onChangeText={setLine2} placeholder="Apt 4B" placeholderTextColor={c.textFaint} />
            </View>

            <View style={s.field}>
              <Text style={[s.label, { color: c.textMuted }]}>City</Text>
              <TextInput style={inputStyle} value={city} onChangeText={setCity} placeholder="Austin" placeholderTextColor={c.textFaint} />
            </View>

            <View style={s.row}>
              <View style={[s.field, { flex: 1 }]}>
                <Text style={[s.label, { color: c.textMuted }]}>State</Text>
                <TextInput
                  style={inputStyle}
                  value={stateCode}
                  onChangeText={setStateCode}
                  placeholder="TX"
                  placeholderTextColor={c.textFaint}
                  autoCapitalize="characters"
                  maxLength={10}
                />
              </View>
              <View style={[s.field, { flex: 1 }]}>
                <Text style={[s.label, { color: c.textMuted }]}>ZIP</Text>
                <TextInput style={inputStyle} value={zip} onChangeText={setZip} placeholder="78701" placeholderTextColor={c.textFaint} keyboardType="numbers-and-punctuation" />
              </View>
            </View>

            <Pressable
              onPress={handleSave}
              disabled={saving}
              style={({ pressed }) => [s.saveBtn, { backgroundColor: c.primary, opacity: pressed || saving ? 0.7 : 1 }]}
            >
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.saveBtnText}>Save &amp; continue to booking</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  body: {
    padding: 18,
    gap: 12,
  },
  field: {
    gap: 5,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  saveBtn: {
    marginTop: 8,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});
