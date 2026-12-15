import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { palette, styles } from './styles';
import { ITag } from './types';

type Scope = 'job' | 'appointment';

interface Props {
  visible: boolean;
  onClose: () => void;
  appointmentId: number;
  jobTags: ITag[];
  appointmentTags: ITag[];
  token: string | null;
  isDark: boolean;
  onSuccess: () => Promise<void> | void;
}

/**
 * Assign tags — same rules as the web (frontend/src/pages/Appointment/CustomerInfoBlock.tsx):
 * a tag lives either on the whole job or on this appointment only; the switch at the bottom
 * says where a newly picked tag goes. Everything is saved at once via POST /jobs/tags/:appointmentId.
 */
export default function TagsModal({ visible, onClose, appointmentId, jobTags: initialJob, appointmentTags: initialAppt, token, isDark, onSuccess }: Props) {
  const insets = useSafeAreaInsets();
  const c = isDark ? palette.dark : palette.light;
  const { companyTags } = useAuth();
  const { showToast } = useToast();
  const [jobTags, setJobTags] = useState<ITag[]>([]);
  const [appointmentTags, setAppointmentTags] = useState<ITag[]>([]);
  const [scope, setScope] = useState<Scope>('job');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setJobTags(initialJob);
    setAppointmentTags(initialAppt);
    setScope('job');
  }, [visible, initialJob, initialAppt]);

  const onJob = (tag: ITag) => jobTags.some((t) => t.id === tag.id);
  const onAppt = (tag: ITag) => appointmentTags.some((t) => t.id === tag.id);
  const without = (list: ITag[], tag: ITag) => list.filter((t) => t.id !== tag.id);

  const toggle = (tag: ITag) => {
    const isJob = onJob(tag);
    const isAppt = onAppt(tag);

    if (!isJob && !isAppt) {
      if (scope === 'job') setJobTags([...jobTags, tag]);
      else setAppointmentTags([...appointmentTags, tag]);
      return;
    }

    // Removing a tag that sits on the other level — ask first, like the web
    const askRemove = (message: string, remove: () => void) =>
      Alert.alert('Remove tag', message, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: remove },
      ]);

    if (scope === 'job') {
      if (isJob) setJobTags(without(jobTags, tag));
      else askRemove('This tag belongs to the appointment. Remove it from the appointment?', () => setAppointmentTags(without(appointmentTags, tag)));
    } else {
      if (isAppt) setAppointmentTags(without(appointmentTags, tag));
      else askRemove('This tag belongs to the job. Remove it from the job?', () => setJobTags(without(jobTags, tag)));
    }
  };

  const save = async () => {
    if (saving || !token) return;
    setSaving(true);
    try {
      const r = await fetch(`${API_URL}/jobs/tags/${appointmentId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ jobTags: jobTags.map((t) => t.id), appointmentTags: appointmentTags.map((t) => t.id) }),
      });
      if (!r.ok) {
        const body = await r.json().catch(() => null);
        throw new Error(body?.message || 'Failed to save tags');
      }
      showToast({ message: 'Tags saved', type: 'success' });
      onClose();
      await onSuccess();
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Failed to save tags');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={[styles.modalCard, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', width: '100%', maxHeight: '85%', paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Assign Tags</Text>
            <Pressable onPress={onClose} hitSlop={15} style={({ pressed }) => [styles.modalCloseBtn, { backgroundColor: c.inputBg }, pressed && { opacity: 0.7 }]}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={14} tintColor={c.textMuted} />
            </Pressable>
          </View>

          <View style={{ gap: 6, marginBottom: 14 }}>
            <Text style={[styles.formLabel, { color: c.textMuted }]}>Assign new tags to</Text>
            <View style={{ flexDirection: 'row', padding: 4, borderRadius: 12, backgroundColor: c.inputBg }}>
              {(['job', 'appointment'] as const).map((s) => {
                const active = scope === s;
                return (
                  <Pressable key={s} onPress={() => setScope(s)} style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9, backgroundColor: active ? (isDark ? '#334155' : '#FFFFFF') : 'transparent' }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: active ? c.primary : c.textMuted }}>{s === 'job' ? 'Entire job' : 'Appointment only'}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {companyTags.length === 0 ? (
            <Text style={{ color: c.textMuted, paddingVertical: 12 }}>No tags yet. Create them in company settings on the web.</Text>
          ) : (
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {companyTags.map((tag) => {
                const isAppt = onAppt(tag);
                const checked = onJob(tag) || isAppt;
                return (
                  <Pressable
                    key={tag.id}
                    onPress={() => toggle(tag)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingVertical: 7,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor: tag.color || c.primary,
                      opacity: pressed ? 0.7 : checked ? 1 : 0.45,
                    })}
                  >
                    {isAppt && <SymbolView name={{ ios: 'calendar', android: 'event', web: 'event' }} size={12} tintColor="#fff" />}
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>{tag.title}</Text>
                    <SymbolView
                      name={checked ? { ios: 'checkmark.square.fill', android: 'check_box', web: 'check_box' } : { ios: 'square', android: 'check_box_outline_blank', web: 'check_box_outline_blank' }}
                      size={14}
                      tintColor="#fff"
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <Text style={{ fontSize: 12, color: c.textMuted, marginTop: 12 }}>
            Tags with the calendar icon are on this appointment only; the rest are on the entire job.
          </Text>

          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={({ pressed }) => [styles.modalActionBtn, { backgroundColor: c.inputBg }, pressed && { opacity: 0.8 }]}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: c.textMuted }}>Cancel</Text>
            </Pressable>
            <Pressable onPress={save} disabled={saving} style={({ pressed }) => [styles.modalActionBtn, { backgroundColor: c.primary, flex: 1.5 }, pressed && { opacity: 0.85 }]}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>Save</Text>}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
