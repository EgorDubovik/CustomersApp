import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import CommentsSheet from './CommentsSheet';
import HoldableBubble, { type BubbleAction, type HoldableBubbleHandle } from './HoldableBubble';
import CommentsBadge from './CommentsBadge';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/components/scheduler/utils/TimeHelper';
import { callsPalette, callsStyles as styles } from './styles';
import { ICallComment, ISmsMessage } from './types';
import { linkify } from '@/utils/linkify';
import TimeWithDate from '@/components/TimeWithDate';
import PhotoViewer from '@/components/chat/PhotoViewer';

// The whole road to the customer — each step is confirmed by a carrier webhook
const STATUS_LABEL: Record<ISmsMessage['status'], string> = {
  received: '',
  queued: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Not delivered',
};

interface Props {
  message: ISmsMessage;
  isDark: boolean;
  onCommentsChange: (message: ISmsMessage, comments: ICallComment[]) => void;
  /** Retries a failed outbound SMS (optimistic send failure or carrier failure) */
  onRetry?: (message: ISmsMessage) => void;
  /** Opened from a push / Mentions: comments start open and this one is highlighted */
  focusKey?: string | null;
  focusCommentId?: string | null;
}

export default function SmsItem({ message, isDark, onCommentsChange, onRetry, focusKey, focusCommentId }: Props) {
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const isOutbound = message.direction === 'outbound';
  const isOptimistic = Boolean(message._optimistic);
  const isSending = message._optimistic === 'sending';
  const isOptimisticFailed = message._optimistic === 'failed';
  const isFailed = isOptimisticFailed || message.status === 'failed';
  const status = isOutbound ? (isOptimisticFailed ? 'Failed' : STATUS_LABEL[message.status] ?? '') : '';
  const media = message.media ?? [];
  // Full-screen photos, as in the staff chat: zoom, swipe between photos, swipe down / ✕ to close
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = useMemo(() => media.map((m, i) => ({ id: i, url: m.url, width: null, height: null })), [media]);
  // Comments sheet: open, and the screen Y it rises from (null → from the bottom)
  const [commentsFrom, setCommentsFrom] = useState<{ y: number | null } | null>(null);
  const bubbleRef = useRef<HoldableBubbleHandle>(null);
  const commentsCount = message.comments?.length ?? 0;
  const { showToast } = useToast();
  const openComments = () => {
    if (!bubbleRef.current) return setCommentsFrom({ y: null });
    bubbleRef.current.measure((y) => setCommentsFrom({ y: Number.isFinite(y) ? y : null }));
  };

  // Long press on the bubble: copy the text, open the comments, or retry failed send
  const actions: BubbleAction[] = [];
  if (isFailed && onRetry)
    actions.push({
      key: 'retry',
      label: 'Retry sending',
      icon: { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' },
      onPress: () => onRetry(message),
    });
  if (message.text)
    actions.push({
      key: 'copy',
      label: 'Copy text',
      icon: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
      onPress: () => {
        Clipboard.setStringAsync(message.text ?? '');
        showToast({ message: 'Copied', type: 'success' });
      },
    });
  if (!isOptimistic)
    actions.push({
      key: 'comments',
      label: commentsCount ? `Comments (${commentsCount})` : 'Add comment',
      icon: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
      onPress: openComments,
    });

  const bubble = (onLongPress: () => void) => (
    <View style={[styles.smsBubble, isOutbound ? styles.bubbleOut : styles.bubbleIn, { backgroundColor: isOutbound ? c.bubbleOut : c.bubbleIn, maxWidth: '100%' }, !isOutbound && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.bubbleInBorder }]}>
      {/* Pictures above the text: a caption is read after the photo */}
      {media.length > 0 && (
        <View style={{ gap: 4, marginBottom: message.text ? 8 : 0 }}>
          {media.map((m, i) => (
            <Pressable key={m.url} onPress={() => setViewing(i)} onLongPress={onLongPress}>
              <Image source={{ uri: m.url }} style={{ width: 200, height: 200, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.1)' }} resizeMode="cover" />
            </Pressable>
          ))}
        </View>
      )}
      {!!message.text && <Text style={{ fontSize: 14, lineHeight: 20, color: isOutbound ? c.bubbleOutText : c.bubbleInText }}>{linkify(message.text, 'l', onLongPress)}</Text>}
    </View>
  );

  useEffect(() => {
    // Opened from a push / Mentions: the list is still scrolling to it, so rise from the bottom
    if (focusKey) setCommentsFrom({ y: null });
  }, [focusKey]);

  return (
    <View style={[styles.bubbleRow, { justifyContent: isOutbound ? 'flex-end' : 'flex-start' }]}>
      <View style={{ maxWidth: '82%' }}>
        {isOutbound && !!message.user?.name && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginBottom: 4 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: message.user.color || c.textMuted }} />
            <Text style={{ fontSize: 11, color: c.textMuted }} numberOfLines={1}>{message.user.name}</Text>
          </View>
        )}
        <HoldableBubble
          ref={bubbleRef}
          align={isOutbound ? 'right' : 'left'}
          isDark={isDark}
          actions={actions}
          style={{ alignSelf: isOutbound ? 'flex-end' : 'flex-start' }}
          renderBubble={bubble}
        />
        <View style={styles.bubbleMeta}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TimeWithDate date={message.created_at} time={`at ${formatDate(message.created_at, 'hh:mm A')}`} style={[styles.metaText, { color: c.textFaint }]} />
            {!isOptimistic && <CommentsBadge count={commentsCount} active={!!commentsFrom} c={c} onPress={openComments} />}
          </View>
          {isSending ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <ActivityIndicator size="small" color={c.textFaint} style={{ transform: [{ scale: 0.65 }] }} />
              <Text style={[styles.metaText, { fontWeight: '600', color: c.textFaint }]}>Sending</Text>
            </View>
          ) : isFailed ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.metaText, { fontWeight: '700', color: c.danger }]}>{status || 'Failed'}</Text>
              {onRetry && (
                <Pressable
                  onPress={() => onRetry(message)}
                  hitSlop={8}
                  style={({ pressed }) => [
                    { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: `${c.danger}1F` },
                    pressed && { opacity: 0.65 },
                  ]}
                >
                  <SymbolView name={{ ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' }} size={11} tintColor={c.danger} />
                  <Text style={[styles.metaText, { fontWeight: '700', color: c.danger }]}>Retry</Text>
                </Pressable>
              )}
            </View>
          ) : (
            !!status && <Text style={[styles.metaText, { fontWeight: '600', color: c.textFaint }]}>{status}</Text>
          )}
        </View>
      </View>

      {photos.length > 0 && <PhotoViewer photos={photos} index={viewing} onClose={() => setViewing(null)} />}

      <CommentsSheet
        visible={!!commentsFrom}
        fromY={commentsFrom?.y}
        onClose={() => setCommentsFrom(null)}
        itemType="sms"
        itemId={message.id}
        comments={message.comments ?? []}
        onCommentsChange={(comments) => onCommentsChange(message, comments)}
        isDark={isDark}
        preview={bubble(() => {})}
        align={isOutbound ? 'right' : 'left'}
        time={`at ${formatDate(message.created_at, 'hh:mm A')}`}
        highlightCommentId={focusCommentId}
      />
    </View>
  );
}
