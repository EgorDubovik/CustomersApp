import React, { useRef } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { palette, styles } from './styles';

export interface FinishAppointmentModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isLoading: boolean;
  totalPaid: number;
  isDark: boolean;
  bottomInset: number;
}

const CONFIRM_GRADIENT_LIGHT = ['#059669', '#10B981', '#14B8A6'] as const;
const CONFIRM_GRADIENT_DARK = ['#059669', '#10B981'] as const;

export default function FinishAppointmentModal({
  visible,
  onClose,
  onConfirm,
  isLoading,
  totalPaid,
  isDark,
  bottomInset,
}: FinishAppointmentModalProps) {
  const c = isDark ? palette.dark : palette.light;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if ((g.dy > 60 || g.vy > 0.4) && !isLoading) {
          onClose();
        }
      },
    }),
  ).current;

  return (
    <Modal
      animationType="slide"
      transparent
      visible={visible}
      onRequestClose={() => {
        if (!isLoading) onClose();
      }}
    >
      <Pressable
        style={styles.modalOverlay}
        onPress={() => {
          if (!isLoading) onClose();
        }}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.modalCard,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              width: '100%',
              paddingBottom: Math.max(bottomInset, 20),
            },
          ]}
        >
          {/* Drag Handle */}
          <View {...pan.panHandlers} style={styles.modalDragArea}>
            <View style={styles.dragHandle} />
          </View>

          {/* Close X */}
          <Pressable
            onPress={onClose}
            disabled={isLoading}
            hitSlop={12}
            style={({ pressed }) => [
              s.closeBtn,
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

          {/* Content */}
          <View style={s.body}>
            <View style={[s.badge, { backgroundColor: c.successMuted }]}>
              <SymbolView
                name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }}
                size={30}
                tintColor={c.success}
              />
            </View>

            <Text style={[s.title, { color: c.text }]}>Payment Received in Full</Text>

            <Text style={[s.message, { color: c.textSecondary }]}>
              Total paid:{' '}
              <Text style={{ fontWeight: '800', color: c.success }}>
                ${totalPaid.toFixed(2)}
              </Text>
              . There is no remaining balance.{'\n'}
              Would you like to mark this appointment as finished?
            </Text>
          </View>

          {/* Actions */}
          <View style={s.actions}>
            <Pressable
              onPress={onConfirm}
              disabled={isLoading}
              style={({ pressed }) => [
                s.confirmOuter,
                {
                  shadowOpacity: isDark ? 0.55 : 0.35,
                },
                pressed && { transform: [{ scale: 0.98 }], opacity: 0.92 },
              ]}
            >
              <LinearGradient
                colors={isDark ? CONFIRM_GRADIENT_DARK : CONFIRM_GRADIENT_LIGHT}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.confirmFill}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <SymbolView
                      name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }}
                      size={18}
                      tintColor="#FFFFFF"
                    />
                    <Text style={s.confirmText}>Finish Appointment</Text>
                  </>
                )}
              </LinearGradient>
            </Pressable>

            <Pressable
              onPress={onClose}
              disabled={isLoading}
              style={({ pressed }) => [
                s.cancelBtn,
                { backgroundColor: c.inputBg },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Text style={[s.cancelText, { color: c.textSecondary }]}>Not now</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  closeBtn: {
    position: 'absolute',
    top: 18,
    right: 18,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  body: {
    alignItems: 'center',
    paddingTop: 12,
    paddingHorizontal: 8,
    gap: 10,
  },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  actions: {
    marginTop: 24,
    gap: 10,
  },
  confirmOuter: {
    height: 50,
    borderRadius: 16,
    backgroundColor: '#10B981',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    elevation: 6,
  },
  confirmFill: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  cancelBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
