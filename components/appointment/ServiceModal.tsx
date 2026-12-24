import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  Platform,
  TextInput,
  ScrollView,
  Switch,
  PanResponder,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { KeyboardAvoidingView } from 'react-native';
import { API_URL } from '@/constants/Config';
import { CompanyService } from '@/context/AuthContext';
import { useFocusOnOpen } from '@/hooks/useFocusOnOpen';
import { getLastTaxable, rememberTaxable } from '@/utils/lastTaxable';
import AiDescriptionField from './AiDescriptionField';
import { IAppointmentDetails, IService } from './types';
import { palette, styles } from './styles';

interface ServiceModalProps {
  visible: boolean;
  onClose: () => void;
  editingService: IService | null;
  appointment: IAppointmentDetails | null;
  token: string | null;
  companyServices: CompanyService[];
  isDark: boolean;
  onSuccess: () => void;
  /**
   * Draft mode for a not-yet-created appointment: the service is handed back instead of
   * being saved to a job (the create screen sends all services along with the appointment).
   */
  onLocalSave?: (service: { title: string; price: number; description: string; taxable: boolean; is_active: boolean }) => void;
  onLocalDelete?: () => void;
}

export default function ServiceModal({
  visible,
  onClose,
  editingService,
  appointment,
  token,
  companyServices,
  isDark,
  onSuccess,
  onLocalSave,
  onLocalDelete,
}: ServiceModalProps) {
  const c = isDark ? palette.dark : palette.light;
  const insets = useSafeAreaInsets();

  // Local Form States
  const [serviceTitle, setServiceTitle] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceDescription, setServiceDescription] = useState('');
  const [serviceTaxable, setServiceTaxable] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [serviceFormLoading, setServiceFormLoading] = useState(false);

  // A saved service brings its own description: the field starts over, dropping an unfinished AI request
  const [descriptionKey, setDescriptionKey] = useState(0);

  // A new service starts from its title: focus opens the keyboard and the saved services
  const titleInputRef = useFocusOnOpen(visible && !editingService);
  // An existing one is mostly opened to change the price: it comes selected, so typing replaces it
  const priceInputRef = useFocusOnOpen(visible && !!editingService, servicePrice);

  // Initialize fields on open/edit change
  useEffect(() => {
    if (visible) {
      if (editingService) {
        setServiceTitle(editingService.title || editingService.name || '');
        setServicePrice(parseFloat(editingService.price).toString());
        setServiceDescription(editingService.description || '');
        setServiceTaxable(editingService.taxable || false);
      } else {
        setServiceTitle('');
        setServicePrice('');
        setServiceDescription('');
        setServiceTaxable(getLastTaxable());
      }
      setShowSuggestions(false);
    }
  }, [visible, editingService]);

  // Swipe gesture to close
  const panService = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return gestureState.dy > 8 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy > 60 || gestureState.vy > 0.4) {
          onClose();
        }
      },
    })
  ).current;

  const handleToggleTaxable = (value: boolean) => {
    setServiceTaxable(value);
    if (!editingService) rememberTaxable(value);
  };

  const handleSaveService = async () => {
    if (serviceFormLoading || (!onLocalSave && (!appointment || !token))) return;

    if (!serviceTitle.trim()) {
      Alert.alert('Required Field', 'Please enter a service title.');
      return;
    }

    const priceNum = parseFloat(servicePrice);
    if (isNaN(priceNum) || priceNum < 0) {
      Alert.alert('Invalid Price', 'Please enter a valid price.');
      return;
    }

    if (onLocalSave) {
      onLocalSave({ title: serviceTitle.trim(), price: priceNum, description: serviceDescription, taxable: serviceTaxable, is_active: true });
      onClose();
      return;
    }
    if (!appointment) return;

    setServiceFormLoading(true);

    const isEdit = !!editingService;
    const method = isEdit ? 'PUT' : 'POST';
    const url = isEdit
      ? `${API_URL}/jobs/services/${appointment.job.id}/${editingService.id}`
      : `${API_URL}/jobs/services/${appointment.job.id}`;

    const payload = {
      title: serviceTitle,
      price: priceNum,
      description: serviceDescription,
      taxable: serviceTaxable,
      is_active: true,
    };

    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`Failed to save service: status ${response.status}`);
      }

      onClose();
      onSuccess();
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Something went wrong while saving.');
    } finally {
      setServiceFormLoading(false);
    }
  };

  const handleDeleteService = () => {
    if (!editingService) return;
    if (onLocalDelete) {
      onLocalDelete();
      onClose();
      return;
    }
    if (!appointment || !token) return;

    Alert.alert(
      'Delete Service',
      `Are you sure you want to delete "${serviceTitle}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setServiceFormLoading(true);
            try {
              const response = await fetch(
                `${API_URL}/jobs/services/${appointment.job.id}/${editingService.id}`,
                {
                  method: 'DELETE',
                  headers: {
                    'Authorization': `Bearer ${token}`,
                  },
                }
              );

              if (!response.ok) {
                if (response.status === 403) {
                  throw new Error('You are not allowed to delete this service');
                }
                throw new Error(`Failed to delete service: status ${response.status}`);
              }

              onClose();
              onSuccess();
            } catch (err: any) {
              console.error(err);
              Alert.alert('Error', err.message || 'Something went wrong while deleting.');
            } finally {
              setServiceFormLoading(false);
            }
          },
        },
      ]
    );
  };

  const handleSelectCompanyService = (item: CompanyService) => {
    setServiceTitle(item.title);
    setServicePrice(parseFloat(item.price).toString());
    setServiceDescription(item.description || '');
    setDescriptionKey((k) => k + 1);
    setShowSuggestions(false);
  };

  if (!appointment && !onLocalSave) return null;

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
        <Pressable style={styles.modalOverlay} onPress={onClose}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.modalCard, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', maxHeight: '85%', width: '100%', paddingBottom: Math.max(insets.bottom, 24) }]}
          >
            {/* Drag Handle */}
            <View {...panService.panHandlers} style={styles.modalDragArea}>
              <View style={styles.dragHandle} />
            </View>

            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                {editingService ? 'Edit Service' : 'Add Service'}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={15}
                style={({ pressed }) => [styles.modalCloseBtn, { backgroundColor: c.inputBg }, pressed && { opacity: 0.7 }]}
              >
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={14}
                  tintColor={c.textMuted}
                />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={{ paddingBottom: 24, gap: 16 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Title input & Autocomplete */}
              <View style={{ zIndex: 10 }}>
                <Text style={[styles.formLabel, { color: c.textMuted }]}>Service Title</Text>
                <TextInput
                  ref={titleInputRef}
                  style={[styles.formInput, { backgroundColor: c.inputBg, color: c.text, borderColor: c.cardBorder }]}
                  placeholder="Enter service title..."
                  placeholderTextColor={c.textMuted}
                  value={serviceTitle}
                  onChangeText={(text) => {
                    setServiceTitle(text);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  // Picking a suggestion doesn't blur: the form's ScrollView hands such taps through
                  onBlur={() => setShowSuggestions(false)}
                />

                {/* Autocomplete suggestions */}
                {showSuggestions && (() => {
                  const filtered = (companyServices || []).filter(s =>
                    s.title.toLowerCase().includes(serviceTitle.toLowerCase())
                  );
                  if (filtered.length === 0) return null;
                  return (
                    // In the flow, not floating: Android gives no swipes to a list that overflows its parent
                    <View style={[styles.suggestionsContainer, { position: 'relative', top: 0, marginTop: 4, backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: c.cardBorder }]}>
                      <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
                        {filtered.map((item) => (
                          <Pressable
                            key={item.id}
                            onPress={() => handleSelectCompanyService(item)}
                            style={({ pressed }) => [
                              styles.suggestionItem,
                              { borderBottomColor: c.divider },
                              pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }
                            ]}
                          >
                            <Text style={{ fontSize: 14, fontWeight: '600', color: c.text }}>{item.title}</Text>
                            <Text style={{ fontSize: 12, color: c.textMuted }}>${parseFloat(item.price).toFixed(2)}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    </View>
                  );
                })()}
              </View>

              {/* Price input */}
              <View>
                <Text style={[styles.formLabel, { color: c.textMuted }]}>Price ($)</Text>
                <TextInput
                  ref={priceInputRef}
                  style={[styles.formInput, { backgroundColor: c.inputBg, color: c.text, borderColor: c.cardBorder }]}
                  placeholder="0.00"
                  placeholderTextColor={c.textMuted}
                  keyboardType="numeric"
                  value={servicePrice}
                  onChangeText={setServicePrice}
                />
              </View>

              <AiDescriptionField
                key={descriptionKey}
                value={serviceDescription}
                onChange={setServiceDescription}
                title={serviceTitle}
                token={token}
                isDark={isDark}
              />

              {/* Taxable switch row */}
              <View style={styles.switchRow}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.text }}>Taxable</Text>
                  <Text style={{ fontSize: 12, color: c.textMuted }}>Apply tax rate to this service</Text>
                </View>
                <Switch
                  value={serviceTaxable}
                  onValueChange={handleToggleTaxable}
                  trackColor={{ false: '#767577', true: c.primary }}
                  thumbColor={Platform.OS === 'android' ? (serviceTaxable ? '#ffffff' : '#f4f3f4') : undefined}
                />
              </View>
            </ScrollView>

            {/* Buttons Row */}
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
              {editingService ? (
                <>
                  <Pressable
                    onPress={handleDeleteService}
                    disabled={serviceFormLoading}
                    style={({ pressed }) => [
                      styles.modalActionBtn,
                      { backgroundColor: c.danger, flex: 1 },
                      (pressed || serviceFormLoading) && { opacity: 0.8 },
                    ]}
                  >
                    {serviceFormLoading ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>Delete</Text>
                    )}
                  </Pressable>
                  <Pressable
                    onPress={handleSaveService}
                    disabled={serviceFormLoading}
                    style={({ pressed }) => [
                      styles.modalActionBtn,
                      { backgroundColor: c.primary, flex: 1 },
                      (pressed || serviceFormLoading) && { opacity: 0.8 },
                    ]}
                  >
                    {serviceFormLoading ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>Save</Text>
                    )}
                  </Pressable>
                </>
              ) : (
                <>
                  <Pressable
                    onPress={onClose}
                    disabled={serviceFormLoading}
                    style={({ pressed }) => [
                      styles.modalActionBtn,
                      { backgroundColor: c.inputBg, flex: 1 },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.text }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveService}
                    disabled={serviceFormLoading}
                    style={({ pressed }) => [
                      styles.modalActionBtn,
                      { backgroundColor: c.primary, flex: 1 },
                      (pressed || serviceFormLoading) && { opacity: 0.8 },
                    ]}
                  >
                    {serviceFormLoading ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>Save</Text>
                    )}
                  </Pressable>
                </>
              )}
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
