import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { useToast } from '@/context/ToastContext';
import { palette } from '../appointment/styles';
import { HeaderIconButton, SectionCard } from '../appointment/tabs/shared';
import { IInvoicePhoto } from './types';

interface Props {
  jobId: number;
  token: string | null;
  images: IInvoicePhoto[];
  selectedIds: number[];
  isDark: boolean;
  onToggleSelect: (id: number) => void;
  onImageUploaded: (image: IInvoicePhoto, localUri: string) => void;
}

type UploadingTile = {
  localId: string;
  uri: string;
};

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.8;
const UPLOAD_TIMEOUT_MS = 120_000;

async function prepareImage(asset: ImagePicker.ImagePickerAsset) {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    const { width, height } = asset;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      context.resize(width >= height ? { width: MAX_DIMENSION } : { height: MAX_DIMENSION });
    }
    const rendered = await context.renderAsync();
    try {
      const saved = await rendered.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
      return { uri: saved.uri, name: `photo-${Date.now()}.jpg`, type: 'image/jpeg' };
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
}

export default function InvoicePhotosSection({
  jobId,
  token,
  images,
  selectedIds,
  isDark,
  onToggleSelect,
  onImageUploaded,
}: Props) {
  const c = isDark ? palette.dark : palette.light;
  const { showToast } = useToast();

  const [uploading, setUploading] = useState<UploadingTile[]>([]);
  const [localPreviews, setLocalPreviews] = useState<Record<number, string>>({});
  const [gridWidth, setGridWidth] = useState(0);
  const queueRunningRef = useRef(false);
  const pendingAssetsRef = useRef<Array<{ localId: string; asset: ImagePicker.ImagePickerAsset }>>([]);

  const tileSize = gridWidth > 0 ? Math.floor((gridWidth - 16) / 3) : 96;

  const uploadSingle = (file: { uri: string; name: string; type: string }, localId: string) =>
    new Promise<IInvoicePhoto | null>((resolve, reject) => {
      const form = new FormData();
      form.append('image', file as any);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_URL}/jobs/${jobId}/images`);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('X-Upload-Id', localId);
      xhr.timeout = UPLOAD_TIMEOUT_MS;

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText)?.image ?? null);
          } catch {
            resolve(null);
          }
        } else {
          let msg = `Upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed?.message) msg = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
          } catch {}
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during photo upload'));
      xhr.ontimeout = () => reject(new Error('Photo upload timed out'));
      xhr.send(form);
    });

  const runQueue = async () => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    try {
      while (pendingAssetsRef.current.length > 0) {
        const next = pendingAssetsRef.current.shift()!;
        try {
          let file;
          try {
            file = await prepareImage(next.asset);
          } catch {
            file = {
              uri: next.asset.uri,
              name: next.asset.fileName || `photo-${Date.now()}.jpg`,
              type: next.asset.mimeType || 'image/jpeg',
            };
          }
          const uploaded = await uploadSingle(file, next.localId);
          if (uploaded) {
            setLocalPreviews((prev) => ({ ...prev, [uploaded.id]: file.uri }));
            onImageUploaded(uploaded, file.uri);
          }
        } catch (err: any) {
          showToast({ message: err?.message || 'Failed to upload photo', type: 'error' });
        } finally {
          setUploading((prev) => prev.filter((item) => item.localId !== next.localId));
        }
      }
    } finally {
      queueRunningRef.current = false;
    }
  };

  const pickAndUpload = async (source: 'camera' | 'library') => {
    if (!token) return;

    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in Settings to take job photos.');
        return;
      }
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photos access needed', 'Allow photo library access in Settings to attach job photos.');
        return;
      }
    }

    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 1,
            allowsMultipleSelection: true,
            selectionLimit: 10,
          });

    if (result.canceled || !result.assets?.length) return;

    const batch = result.assets.map((asset, index) => ({
      localId: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      asset,
    }));
    setUploading((prev) => [...prev, ...batch.map((b) => ({ localId: b.localId, uri: b.asset.uri }))]);
    pendingAssetsRef.current.push(...batch);
    void runQueue();
  };

  return (
    <SectionCard
      title="Attach Photos"
      icon={{ ios: 'photo.on.rectangle.angled', android: 'photo_library', web: 'photo_library' }}
      iconColor={c.primary}
      iconBg={c.primaryMuted}
      c={c}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {selectedIds.length > 0 && (
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.primary }}>{selectedIds.length} selected</Text>
          )}
          <HeaderIconButton
            icon={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }}
            onPress={() => pickAndUpload('camera')}
            c={c}
          />
          <HeaderIconButton
            icon={{ ios: 'plus', android: 'add', web: 'add' }}
            onPress={() => pickAndUpload('library')}
            c={c}
          />
        </View>
      }
    >
      <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 16 }}>
        Tap photos to attach them to the invoice email, or upload new photos to this job.
      </Text>

      <View
        onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}
      >
        {images.map((img) => {
          const isSelected = selectedIds.includes(img.id);
          return (
            <Pressable
              key={img.id}
              onPress={() => onToggleSelect(img.id)}
              style={{
                width: tileSize,
                height: tileSize,
                borderRadius: 10,
                overflow: 'hidden',
                borderWidth: 2,
                borderColor: isSelected ? c.primary : 'transparent',
                backgroundColor: c.inputBg,
              }}
            >
              <Image source={{ uri: localPreviews[img.id] || img.path }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              {isSelected && (
                <View
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: c.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={12} tintColor="#fff" />
                </View>
              )}
            </Pressable>
          );
        })}

        {uploading.map((item) => (
          <View
            key={item.localId}
            style={{
              width: tileSize,
              height: tileSize,
              borderRadius: 10,
              overflow: 'hidden',
              backgroundColor: c.inputBg,
            }}
          >
            <Image source={{ uri: item.uri }} style={{ width: '100%', height: '100%', opacity: 0.5 }} resizeMode="cover" />
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(0,0,0,0.35)',
              }}
            >
              <ActivityIndicator size="small" color="#fff" />
            </View>
          </View>
        ))}
      </View>

      {images.length === 0 && uploading.length === 0 && (
        <Pressable
          onPress={() => pickAndUpload('library')}
          style={({ pressed }) => [
            {
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: c.cardBorder,
              borderRadius: 12,
              paddingVertical: 18,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.textMuted }}>
            No photos yet. Tap + or Camera to upload.
          </Text>
        </Pressable>
      )}
    </SectionCard>
  );
}
