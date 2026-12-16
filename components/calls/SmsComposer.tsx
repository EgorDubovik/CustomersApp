import React, { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Image, Platform, Pressable, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SymbolView } from 'expo-symbols';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '@/constants/Config';
import { CompanyPhone, useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { callsPalette, callsStyles as styles } from './styles';
import { ISmsBookingAction, ISmsMedia, ISmsMessage } from './types';

interface Props {
  isDark: boolean;
  conversationId: string;
  /** Our number the conversation runs on — the carriers check this exact number against 10DLC */
  companyPhone: CompanyPhone | null;
  /** Shown next to the field so the dispatcher sees who the text goes to */
  recipientLabel?: string;
  /** Fires immediately on tap so the conversation shows an optimistic bubble while the request runs */
  onSend: (payload: { text: string; media: ISmsMedia[] }) => void;
  /** Fired when dispatcher taps the AI-detected booking action (Create customer / Add address & book / Create appointment) */
  onBookingAction?: (action: ISmsBookingAction) => void;
}

// GSM-7 single segment; longer texts are split by the carrier. Shown only once the
// message gets close to the limit so the counter doesn't add noise to short texts.
const SMS_SEGMENT = 160;
/** Same limit as the backend: beyond this it's a broadcast, not a conversation */
const SMS_MAX_LENGTH = 1600;
/** Pictures per message; the backend accepts the same — carriers cap the total weight */
const MMS_MAX_ATTACHMENTS = 3;
// The backend re-compresses anyway; a smaller file just uploads faster over cellular
const MAX_DIMENSION = 1600;

const DLC_REQUIRED = '10DLC registration required to send messages';
const PHONE_STATUS_HINT: Record<string, string> = {
  NOT_ASSIGNED: 'This number is not linked to your 10DLC campaign yet',
  PENDING: 'This number is being linked to your 10DLC campaign — SMS will unlock once carriers confirm',
  FAILED: 'Carriers refused to link this number to your 10DLC campaign — SMS cannot be sent from it',
};

async function errorMessage(r: Response, fallback: string): Promise<string> {
  try {
    const body = await r.json();
    const m = body?.message;
    return (Array.isArray(m) ? m.join(', ') : m) || fallback;
  } catch {
    return fallback;
  }
}

async function prepareImage(asset: ImagePicker.ImagePickerAsset) {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    const { width, height } = asset;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      context.resize(width >= height ? { width: MAX_DIMENSION } : { height: MAX_DIMENSION });
    }
    const rendered = await context.renderAsync();
    try {
      const saved = await rendered.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      return { uri: saved.uri, name: `mms-${Date.now()}.jpg`, type: 'image/jpeg' };
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
}

/**
 * SMS composer pinned to the bottom of the conversation — the same rules as on the web:
 * - a number not routed through our telephony (OpenPhone, provider = null) can't text: no composer;
 * - our number texts only after 10DLC is approved and the number is linked to the campaign;
 * - up to 3 pictures (MMS) and AI reply suggestions.
 */
export default function SmsComposer({ isDark, conversationId, companyPhone, recipientLabel, onSend, onBookingAction }: Props) {
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const insets = useSafeAreaInsets();
  const { token, smsDlcApproved } = useAuth();
  const { showToast } = useToast();
  const inputRef = useRef<TextInput>(null);

  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [bookingAction, setBookingAction] = useState<ISmsBookingAction | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  // Pictures go to storage right away: by the time of sending the carrier needs their links
  const [attachments, setAttachments] = useState<ISmsMedia[]>([]);
  const [uploading, setUploading] = useState(0);

  useEffect(() => {
    setText('');
    setSuggestions([]);
    setBookingAction(null);
    setAttachments([]);
  }, [conversationId]);

  const hasOurProvider = Boolean(companyPhone?.provider);
  const phoneStatus = companyPhone?.sms_status ?? 'NOT_ASSIGNED';
  const canSendSms = hasOurProvider && smsDlcApproved && phoneStatus === 'ASSIGNED';
  // A company without registration sees the general text: the number's state means nothing to it yet
  const blockedHint = !hasOurProvider
    ? 'SMS sending is unavailable on this number'
    : !smsDlcApproved
      ? DLC_REQUIRED
      : PHONE_STATUS_HINT[phoneStatus] ?? DLC_REQUIRED;

  const wrapStyle = [styles.composerWrap, { backgroundColor: c.card, borderTopColor: c.cardBorder, paddingBottom: Math.max(insets.bottom, 10) }];
  const authHeaders = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const canSend = canSendSms && hasContent && uploading === 0;
  const showCounter = canSendSms && text.length > SMS_SEGMENT * 0.75;
  const segments = Math.max(1, Math.ceil(text.length / SMS_SEGMENT));

  const send = () => {
    if (!canSend) return;
    const payload = { text: text.trim(), media: attachments };
    setText('');
    setSuggestions([]);
    setAttachments([]);
    onSend(payload);
  };

  /**
   * AI assistant: suggests 3 replies when SMS sending is enabled, and extracts
   * booking/customer action from the recent SMS + call summaries even when SMS is disabled.
   */
  const suggest = async () => {
    if (suggesting) return;
    setSuggesting(true);
    setSuggestions([]);
    try {
      const r = await fetch(`${API_URL}/telephony/sms/suggest`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: conversationId, draft: canSendSms ? text.trim() : '' }),
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Failed to get AI suggestions'));
      const data = await r.json();
      const nextReplies: string[] = Array.isArray(data?.replies) ? data.replies : [];
      const nextBooking: ISmsBookingAction | null = data?.booking_action ?? null;
      if (!nextReplies.length && !nextBooking) {
        showToast({
          message: canSendSms ? 'AI has no suggestions for this conversation' : 'No booking details found in this conversation',
          type: 'info',
        });
        return;
      }
      setSuggestions(nextReplies);
      setBookingAction(nextBooking);
    } catch (err: any) {
      showToast({ message: err.message || 'Failed to get AI suggestions', type: 'error' });
    } finally {
      setSuggesting(false);
    }
  };

  const applySuggestion = (reply: string) => {
    setText(reply);
    setSuggestions([]);
    inputRef.current?.focus();
  };

  const upload = async (asset: ImagePicker.ImagePickerAsset) => {
    const file = await prepareImage(asset);
    const form = new FormData();
    form.append('image', file as any);
    // XMLHttpRequest, not fetch: the global fetch here is expo/fetch, which can't send a
    // { uri, name, type } file in FormData ("Unsupported FormData value format")
    return new Promise<ISmsMedia>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_URL}/telephony/sms/media`);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.timeout = 120_000;
      xhr.onload = () => {
        let body: any = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status >= 200 && xhr.status < 300 && body?.url) return resolve(body as ISmsMedia);
        const m = body?.message;
        reject(new Error((Array.isArray(m) ? m.join(', ') : m) || `Failed to attach the image (status ${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error('Network error while attaching the image'));
      xhr.ontimeout = () => reject(new Error('Attaching the image timed out'));
      xhr.send(form);
    });
  };

  const pickFrom = async (source: 'camera' | 'library') => {
    const free = MMS_MAX_ATTACHMENTS - attachments.length;
    if (free <= 0) {
      showToast({ message: `Up to ${MMS_MAX_ATTACHMENTS} images per message`, type: 'info' });
      return;
    }
    const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showToast({ message: source === 'camera' ? 'Camera access is needed to take a photo' : 'Photo library access is needed to attach images', type: 'error' });
      return;
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: free > 1, selectionLimit: free });
    if (result.canceled || !result.assets?.length) return;

    const assets = result.assets.slice(0, free);
    setUploading((n) => n + assets.length);
    for (const asset of assets) {
      try {
        const media = await upload(asset);
        setAttachments((prev) => (prev.length < MMS_MAX_ATTACHMENTS ? [...prev, media] : prev));
      } catch (err: any) {
        showToast({ message: err.message || 'Failed to attach the image', type: 'error' });
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const attach = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: ['Take Photo', 'Choose from Library', 'Cancel'], cancelButtonIndex: 2 }, (i) => {
        if (i === 0) pickFrom('camera');
        if (i === 1) pickFrom('library');
      });
    } else {
      Alert.alert('Attach image', undefined, [
        { text: 'Take Photo', onPress: () => pickFrom('camera') },
        { text: 'Choose from Library', onPress: () => pickFrom('library') },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const attachFull = attachments.length + uploading >= MMS_MAX_ATTACHMENTS;

  const bookingTitle =
    bookingAction?.type === 'create_customer'
      ? 'NEW CUSTOMER DETECTED'
      : bookingAction?.type === 'add_address_and_book'
        ? 'NEW ADDRESS DETECTED'
        : 'APPOINTMENT DETECTED';

  const bookingButtonLabel =
    bookingAction?.type === 'create_customer'
      ? 'Create customer'
      : bookingAction?.type === 'add_address_and_book'
        ? 'Add address & book'
        : 'Create appointment';

  const bookingMeta = bookingAction
    ? [
        bookingAction.name,
        bookingAction.address,
        bookingAction.appointment_time
          ? new Date(bookingAction.appointment_time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const aiPanels = (
    <>
      {/* AI replies / analyzing state above the field */}
      {(suggesting || suggestions.length > 0) && (
        <View style={{ borderRadius: 14, borderWidth: 1, borderColor: c.primary + '55', backgroundColor: c.primaryMuted, padding: 8, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: c.primary }}>
              {suggesting && !canSendSms ? 'ANALYZING CONVERSATION...' : 'AI SUGGESTIONS'}
            </Text>
            {!suggesting && (
              <Pressable onPress={() => setSuggestions([])} hitSlop={10}>
                <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={12} tintColor={c.textFaint} />
              </Pressable>
            )}
          </View>
          {suggesting
            ? (canSendSms ? [0, 1, 2] : [0]).map((i) => (
                <View key={i} style={{ borderRadius: 10, paddingHorizontal: 10, paddingVertical: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder, gap: 6 }}>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: c.inputBg }} />
                  <View style={{ height: 8, borderRadius: 4, width: '66%', backgroundColor: c.inputBg }} />
                </View>
              ))
            : suggestions.map((reply, i) => (
                <Pressable
                  key={i}
                  onPress={() => applySuggestion(reply)}
                  style={({ pressed }) => ({ borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: c.card, borderWidth: 1, borderColor: pressed ? c.primary : c.cardBorder })}
                >
                  <Text style={{ fontSize: 14, lineHeight: 19, color: c.text }}>{reply}</Text>
                </Pressable>
              ))}
        </View>
      )}

      {/* Booking action card — stays visible even after picking an SMS reply */}
      {!suggesting && bookingAction && onBookingAction && (
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: c.success + '66',
            backgroundColor: c.success + '14',
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.5, color: c.success }}>{bookingTitle}</Text>
              {!!bookingMeta && (
                <Text style={{ fontSize: 12, color: c.text, marginTop: 2 }} numberOfLines={2}>
                  {bookingMeta}
                </Text>
              )}
            </View>
            <Pressable onPress={() => setBookingAction(null)} hitSlop={10}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={12} tintColor={c.textFaint} />
            </Pressable>
          </View>
          <Pressable
            onPress={() => onBookingAction(bookingAction)}
            style={({ pressed }) => ({
              borderRadius: 10,
              paddingVertical: 9,
              paddingHorizontal: 12,
              backgroundColor: c.success,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <SymbolView
              name={
                bookingAction.type === 'create_customer'
                  ? { ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }
                  : bookingAction.type === 'add_address_and_book'
                    ? { ios: 'mappin.and.ellipse', android: 'add_location_alt', web: 'add_location_alt' }
                    : { ios: 'calendar.badge.plus', android: 'event', web: 'event' }
              }
              size={14}
              tintColor="#fff"
            />
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>{bookingButtonLabel}</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  if (!canSendSms) {
    return (
      <View style={wrapStyle}>
        {aiPanels}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: c.inputBg }}>
          <SymbolView name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }} size={15} tintColor={c.warning} />
          <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: c.textMuted }}>{blockedHint}</Text>
          <Pressable onPress={suggest} disabled={suggesting} hitSlop={6} style={({ pressed }) => [styles.composerAiBtn, (pressed || suggesting) && { opacity: 0.6 }]}>
            <LinearGradient colors={['#818CF8', '#C084FC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.composerAiGradient}>
              <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} size={14} tintColor="#fff" />
            </LinearGradient>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={wrapStyle}>
      {aiPanels}

      {/* What will go out — and a way to take it back */}
      {(attachments.length > 0 || uploading > 0) && (
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 4, paddingTop: 6 }}>
          {attachments.map((m) => (
            <View key={m.url}>
              <Image source={{ uri: m.url }} style={{ width: 60, height: 60, borderRadius: 10, backgroundColor: c.inputBg }} />
              <Pressable
                onPress={() => setAttachments((prev) => prev.filter((x) => x.url !== m.url))}
                hitSlop={8}
                style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: '#374151', alignItems: 'center', justifyContent: 'center' }}
              >
                <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={9} tintColor="#fff" />
              </Pressable>
            </View>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <View key={`up-${i}`} style={{ width: 60, height: 60, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: c.cardBorder, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={c.primary} />
            </View>
          ))}
        </View>
      )}

      {showCounter && (
        <View style={[styles.composerMetaRow, { justifyContent: 'flex-end' }]}>
          <Text style={{ fontSize: 11, fontVariant: ['tabular-nums'], color: text.length > SMS_SEGMENT ? c.warning : c.textFaint }}>
            {text.length}/{SMS_SEGMENT}
            {segments > 1 ? ` · ${segments} parts` : ''}
          </Text>
        </View>
      )}

      <View style={styles.composerRow}>
        {/* Attach photo */}
        <Pressable
          onPress={attach}
          disabled={attachFull}
          hitSlop={6}
          style={({ pressed }) => [styles.composerIconBtn, { backgroundColor: c.inputBg, opacity: attachFull ? 0.4 : 1 }, pressed && { opacity: 0.6 }]}
        >
          <SymbolView name={{ ios: 'photo.on.rectangle', android: 'add_photo_alternate', web: 'add_photo_alternate' }} size={18} tintColor={c.textMuted} />
        </Pressable>

        {/* Field with the AI helper inside its trailing edge */}
        <View style={[styles.composerField, { backgroundColor: c.inputBg, borderColor: focused ? c.primary : c.cardBorder }]}>
          <TextInput
            ref={inputRef}
            value={text}
            onChangeText={setText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Message"
            placeholderTextColor={c.textFaint}
            multiline
            maxLength={SMS_MAX_LENGTH}
            style={[styles.composerInput, !text && styles.composerInputEmpty, { color: c.text }]}
          />
          <Pressable onPress={suggest} disabled={suggesting} hitSlop={6} style={({ pressed }) => [styles.composerAiBtn, (pressed || suggesting) && { opacity: 0.6 }]}>
            <LinearGradient colors={['#818CF8', '#C084FC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.composerAiGradient}>
              <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} size={14} tintColor="#fff" />
            </LinearGradient>
          </Pressable>
        </View>

        {/* Send */}
        <Pressable
          onPress={send}
          disabled={!canSend}
          hitSlop={6}
          style={({ pressed }) => [styles.composerSendBtn, { backgroundColor: canSend ? c.primary : c.inputBg }, pressed && canSend && { transform: [{ scale: 0.94 }], opacity: 0.9 }]}
        >
          <SymbolView name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }} size={18} tintColor={canSend ? '#fff' : c.textFaint} />
        </Pressable>
      </View>
    </View>
  );
}
