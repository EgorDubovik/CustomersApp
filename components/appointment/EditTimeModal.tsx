import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView, ScrollView } from 'react-native-gesture-handler';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { useToast } from '@/context/ToastContext';
import { parseLocalDateTime } from '@/components/scheduler/utils/weeks';
import DateTimeRangePicker from './DateTimeRangePicker';
import { IAppointmentDetails } from './types';
import { palette, styles } from './styles';

interface EditTimeModalProps {
  visible: boolean;
  onClose: () => void;
  appointment: IAppointmentDetails | null;
  token: string | null;
  isDark: boolean;
  formatDate: (dateStr: string | Date, formatStr: string) => string;
  onSuccess: () => void;
}

export default function EditTimeModal({
  visible,
  onClose,
  appointment,
  token,
  isDark,
  formatDate,
  onSuccess,
}: EditTimeModalProps) {
  const c = isDark ? palette.dark : palette.light;
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  // Local States
  const [editTimeFrom, setEditTimeFrom] = useState<Date>(new Date());
  const [editTimeTo, setEditTimeTo] = useState<Date>(new Date());
  const [timeToIsSelected, setTimeToIsSelected] = useState(false);
  const [updateTimeLoading, setUpdateTimeLoading] = useState(false);
  const [selectedEditTab, setSelectedEditTab] = useState<'from' | 'to'>('from');
  const scrollRef = useRef<any>(null);

  // Initialize fields on open (parseLocalDateTime avoids UTC shifting wall-clock strings)
  useEffect(() => {
    if (visible && appointment) {
      const start = appointment.start ? parseLocalDateTime(appointment.start) : new Date();
      const end = appointment.end ? parseLocalDateTime(appointment.end) : new Date(start.getTime() + 2 * 3600_000);
      setEditTimeFrom(start);
      setEditTimeTo(end);
      setTimeToIsSelected(false);
      setSelectedEditTab('from');
    }
  }, [visible, appointment]);

  const manualIsoString = (date: Date) => {
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}T${date.getHours().toString().padStart(2, '0')}:${date
      .getMinutes()
      .toString()
      .padStart(2, '0')}:${date.getSeconds().toString().padStart(2, '0')}Z`;
  };

  const applyTimeChange = (which: 'from' | 'to', selectedDate: Date) => {
    if (which === 'from') {
      setEditTimeFrom(selectedDate);
      if (!timeToIsSelected) {
        setEditTimeTo(new Date(selectedDate.getTime() + 2 * 3600_000));
      }
    } else {
      setTimeToIsSelected(true);
      setEditTimeTo(selectedDate);
    }
  };

  const handleUpdateAppointmentTime = async () => {
    if (updateTimeLoading || !appointment || !token) return;
    if (editTimeTo <= editTimeFrom) {
      Alert.alert('Invalid Range', '"To" must be later than "From".');
      return;
    }
    setUpdateTimeLoading(true);

    try {
      const response = await fetch(`${API_URL}/appointments/${appointment.id}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          timeFrom: manualIsoString(editTimeFrom),
          timeTo: manualIsoString(editTimeTo),
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned status code ${response.status}`);
      }

      showToast({ message: 'Appointment time updated successfully', type: 'success' });
      onClose();
      onSuccess();
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Failed to update appointment time.');
    } finally {
      setUpdateTimeLoading(false);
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
      <GestureHandlerRootView style={{ flex: 1 }}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.modalCard,
            { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', maxHeight: '90%', width: '100%', paddingBottom: Math.max(insets.bottom, 24) },
          ]}
        >
          {/* Header */}
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Edit Appointment Time</Text>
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

          <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
            <DateTimeRangePicker
              timeFrom={editTimeFrom}
              timeTo={editTimeTo}
              activeTab={selectedEditTab}
              onActiveTabChange={setSelectedEditTab}
              onChangeFrom={(date) => applyTimeChange('from', date)}
              onChangeTo={(date) => applyTimeChange('to', date)}
              isDark={isDark}
              minuteStep={15}
              accentColor={c.primary}
              externalScrollRef={scrollRef}
              showResetLock={timeToIsSelected}
              onResetLock={() => {
                setTimeToIsSelected(false);
                setEditTimeTo(new Date(editTimeFrom.getTime() + 2 * 3600_000));
              }}
            />
          </ScrollView>

          {/* Actions */}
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
              onPress={handleUpdateAppointmentTime}
              disabled={updateTimeLoading}
              style={({ pressed }) => [
                styles.modalActionBtn,
                { backgroundColor: c.primary, flex: 1.5 },
                pressed && { opacity: 0.85 },
              ]}
            >
              {updateTimeLoading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>Update</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
      </GestureHandlerRootView>
    </Modal>
  );
}
