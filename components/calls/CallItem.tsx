import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import { formatDate } from '@/components/scheduler/utils/TimeHelper';
import { useToast } from '@/context/ToastContext';
import { linkify } from '@/utils/linkify';
import AudioPlayer from './AudioPlayer';
import { callsPalette, callsStyles as styles } from './styles';
import { ICall, ICallComment, ISmsBookingAction } from './types';
import { formatCallDuration, formatClock, getCallAttribution, getCallSummaryState, pendingTimeLeftMs } from './helpers';
import IndeterminateBar from './IndeterminateBar';
import CommentsSheet from './CommentsSheet';
import HoldableBubble, { type BubbleAction, type HoldableBubbleHandle } from './HoldableBubble';
import CommentsBadge from './CommentsBadge';
import TimeWithDate from '@/components/TimeWithDate';


interface Props {
  call: ICall;
  isDark: boolean;
  onCommentsChange: (call: ICall, comments: ICallComment[]) => void;
  onShowTranscription: (callId: string) => void;
  /** "Request call summary": send the recording to AI transcription */
  onRequestSummary: (call: ICall) => Promise<void>;
  /** Smart booking action derived from call.ai_details.extracted_data */
  bookingAction?: ISmsBookingAction | null;
  onBookingAction?: (action: ISmsBookingAction) => void;
  /** Opened from a push / Mentions: comments start open and this one is highlighted */
  focusKey?: string | null;
  focusCommentId?: string | null;
}

/** Seconds since `since`, ticking once a second while `enabled` */
const useElapsedSeconds = (since: string | null | undefined, enabled: boolean) => {
  const calc = () => (since ? Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 1000)) : 0);
  const [seconds, setSeconds] = useState(calc);
  useEffect(() => {
    if (!enabled || !since) return;
    setSeconds(calc());
    const t = setInterval(() => setSeconds(calc()), 1000);
    return () => clearInterval(t);
  }, [since, enabled]);
  return seconds;
};

export default function CallItem({ call, isDark, onCommentsChange, onShowTranscription, onRequestSummary, bookingAction, onBookingAction, focusKey, focusCommentId }: Props) {
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const { showToast } = useToast();

  const [showSummary, setShowSummary] = useState(false);

  // AI summary: loading bar while the worker has it, error with retry, or a request button.
  // Waiting longer than the timeout counts as a failure — re-render when it runs out so the bar doesn't spin forever.
  const [, setSummaryTick] = useState(0);
  const [requestingSummary, setRequestingSummary] = useState(false);
  const summaryState = getCallSummaryState(call);
  useEffect(() => {
    if (summaryState !== 'pending') return;
    const t = setTimeout(() => setSummaryTick((v) => v + 1), Math.max(0, pendingTimeLeftMs(call)) + 1000);
    return () => clearTimeout(t);
  }, [summaryState, call.ai_requested_at]);
  const requestSummary = async () => {
    if (requestingSummary) return;
    setRequestingSummary(true);
    try {
      await onRequestSummary(call);
    } finally {
      setRequestingSummary(false);
    }
  };
  const summaryLoading = summaryState !== 'ready' && (summaryState === 'pending' || requestingSummary);
  const summaryRequestable = !requestingSummary && (summaryState === 'failed' || summaryState === 'requestable');
  // Comments sheet: open, and the screen Y it rises from (null → from the bottom)
  const [commentsFrom, setCommentsFrom] = useState<{ y: number | null } | null>(null);
  const bubbleRef = useRef<HoldableBubbleHandle>(null);

  // Jumped here from a push / Mentions → open the comments (the list is still scrolling, so from the bottom)
  useEffect(() => {
    if (!focusKey) return;
    setCommentsFrom({ y: null });
  }, [focusKey]);

  const isOutgoing = call.direction === 'outgoing';
  const isCompleted = call.status === 'completed';
  const isVoicemail = Boolean(call.voicemail_url);
  const isMissed = call.is_missed_call || call.status === 'no-answer' || isVoicemail;
  const voicemailText = call.voicemail_transcription?.trim() || '';
  const audioUrl = (isVoicemail ? call.voicemail_url : call.recording_url) || call.voicemail_url || call.recording_url || '';
  const hasRecord = Boolean(audioUrl);
  const audioDuration = isVoicemail ? Number(call.voicemail_duration) || call.duration_seconds || 0 : call.duration_seconds || 0;

  // Live call: ringing until answered_at, then "in progress" until completed_at (never live if voicemail already exists)
  const isLive = !isVoicemail && !call.completed_at && (call.status === 'ringing' || call.status === 'active');
  const isOngoing = isLive && !!call.answered_at;
  const isRinging = isLive && !call.answered_at;
  const elapsed = useElapsedSeconds(call.answered_at, isOngoing);

  const secondsSinceEnd = call.completed_at ? Math.floor((Date.now() - new Date(call.completed_at).getTime()) / 1000) : 100;
  const recordingExpected = call.recording_expected ?? true;
  const isWaitingForRecording = isCompleted && !hasRecord && recordingExpected && secondsSinceEnd < 30;
  const callDuration = call.duration_seconds > 0 ? formatCallDuration(call.duration_seconds) : '';
  const { actorLabel, actorColor, hangupLabel } = getCallAttribution(call);
  // Keep actor label concise: left/right + bubble color already convey incoming vs outgoing
  const compactActorLabel =
    actorLabel && !actorLabel.startsWith('Declined by')
      ? call.user?.name?.trim() || actorLabel
      : actorLabel;
  const missedLabel = isVoicemail
    ? 'Missed call · voicemail'
    : isOutgoing
      ? call.hung_up_by === 'dispatcher'
        ? 'Cancelled call'
        : 'No answer'
      : 'Missed call';

  // Bubble colours: outgoing = primary with white text, incoming = grey with dark text
  const bubbleBg = isOutgoing ? c.bubbleOut : c.bubbleIn;
  const bubbleText = isOutgoing ? c.bubbleOutText : c.bubbleInText;
  const bubbleMuted = isOutgoing ? 'rgba(255,255,255,0.75)' : c.textMuted;
  const trackColor = isOutgoing ? 'rgba(255,255,255,0.28)' : isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

  const commentsCount = call.comments?.length ?? 0;
  const openComments = () => {
    if (!bubbleRef.current) return setCommentsFrom({ y: null });
    bubbleRef.current.measure((y) => setCommentsFrom({ y: Number.isFinite(y) ? y : null }));
  };
  // Long press on the bubble: comments and, when the call was recorded / analysed, its transcription
  const hasTranscription = !!call.ai_details?.transcription || !!call.ai_details?.summary || (isCompleted && hasRecord);
  const actions: BubbleAction[] = [
    ...(isVoicemail && voicemailText
      ? [
          {
            key: 'copy',
            label: 'Copy text',
            icon: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' } as BubbleAction['icon'],
            onPress: () => {
              Clipboard.setStringAsync(voicemailText);
              showToast({ message: 'Copied', type: 'success' });
            },
          },
        ]
      : []),
    {
      key: 'comments',
      label: commentsCount ? `Comments (${commentsCount})` : 'Add comment',
      icon: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
      onPress: openComments,
    },
  ];
  if (hasTranscription)
    actions.push({
      key: 'transcription',
      label: 'Transcription',
      icon: { ios: 'text.quote', android: 'subject', web: 'subject' },
      onPress: () => onShowTranscription(call.id),
    });

  const bubble = (onLongPress?: () => void) => (
    <View style={[styles.bubble, isOutgoing ? styles.bubbleOut : styles.bubbleIn, { backgroundColor: bubbleBg, maxWidth: '100%', gap: 8 }, !isOutgoing && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.bubbleInBorder }]}>
      {isMissed && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <SymbolView name={{ ios: 'phone.down.fill', android: 'phone_missed', web: 'phone_missed' }} size={16} tintColor={isOutgoing ? 'rgba(255,255,255,0.85)' : c.danger} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: isOutgoing ? '#FFFFFF' : c.danger }}>{missedLabel}</Text>
        </View>
      )}

      {(isRinging || isOngoing) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: isOngoing ? c.success : bubbleMuted }} />
          <Text style={{ flex: 1, fontSize: 13, fontStyle: 'italic', color: bubbleMuted }}>
            {isOngoing ? 'Call in progress' : isOutgoing ? 'Outgoing call…' : 'Incoming call…'}
          </Text>
          {isOngoing && <Text style={{ fontSize: 12, fontWeight: '700', color: bubbleText, fontVariant: ['tabular-nums'] }}>{formatClock(elapsed)}</Text>}
        </View>
      )}

      {(isCompleted || isVoicemail) &&
        (hasRecord ? (
          <AudioPlayer url={audioUrl} durationHint={audioDuration} tint={bubbleText} trackColor={trackColor} textColor={bubbleMuted} />
        ) : isWaitingForRecording ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator size="small" color={bubbleMuted} />
            <Text style={{ fontSize: 12, fontStyle: 'italic', color: bubbleMuted }}>Recording processing…</Text>
          </View>
        ) : (
          <Text style={{ fontSize: 12, fontStyle: 'italic', color: bubbleMuted }}>
            No record{callDuration ? `. Call duration: ${callDuration}` : ''}
          </Text>
        ))}

      {isVoicemail && !!voicemailText && (
        <View
          style={{
            marginTop: 2,
            paddingTop: 8,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: isOutgoing ? 'rgba(255,255,255,0.3)' : c.divider,
          }}
        >
          <Text style={{ fontSize: 14, lineHeight: 20, color: bubbleText }}>
            {linkify(voicemailText, 'vm', onLongPress)}
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.callBlock}>
      <View style={{ flexDirection: 'row', justifyContent: isOutgoing ? 'flex-end' : 'flex-start' }}>
        <View style={{ maxWidth: '88%', ...(hasRecord || isLive ? { minWidth: 240 } : { alignItems: isOutgoing ? 'flex-end' : 'flex-start' }) }}>
          {!!compactActorLabel && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: isOutgoing ? 'flex-end' : 'flex-start', gap: 5, marginBottom: 3, paddingHorizontal: 2 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: actorColor || c.textMuted }} />
              <Text style={{ fontSize: 11, fontWeight: '500', color: c.textMuted }} numberOfLines={1}>{compactActorLabel}</Text>
            </View>
          )}
          {/* ─── Bubble: hold it for the menu (comments, transcription) ─── */}
          <HoldableBubble
            ref={bubbleRef}
            align={isOutgoing ? 'right' : 'left'}
            isDark={isDark}
            actions={actions}
            renderBubble={bubble}
          />

          {/* ─── Meta row: natural reading order (time · hangup) + quiet single-chip summary action ─── */}
          <View style={[styles.bubbleMeta, { flexDirection: isOutgoing ? 'row-reverse' : 'row', alignItems: 'center', columnGap: 10 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap', flexShrink: 1 }}>
              <TimeWithDate date={call.created_at} time={`at ${formatDate(call.created_at, 'hh:mm A')}`} style={[styles.metaText, { color: c.textFaint }]} />
              {!!hangupLabel && <Text style={[styles.metaText, { color: c.textFaint }]}>· {hangupLabel}</Text>}
              <CommentsBadge count={commentsCount} active={!!commentsFrom} c={c} onPress={openComments} />
            </View>
            {summaryState === 'ready' && (
              <Pressable
                onPress={() => setShowSummary((v) => !v)}
                hitSlop={6}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 3, opacity: pressed ? 0.6 : 1 }]}
              >
                <SymbolView
                  name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }}
                  size={11}
                  tintColor={showSummary ? c.primary : c.textMuted}
                />
                <Text style={[styles.metaLink, { color: showSummary ? c.primary : c.textMuted }]}>Summary</Text>
              </Pressable>
            )}
            {summaryLoading && (
              <View accessibilityRole="progressbar" accessibilityLabel="Generating call summary" style={{ alignItems: isOutgoing ? 'flex-start' : 'flex-end', gap: 3 }}>
                <Text style={[styles.metaText, { color: c.textMuted }]}>Summarizing…</Text>
                <IndeterminateBar color={c.primary} trackColor={c.primaryMuted} />
              </View>
            )}
            {summaryRequestable && (
              <Pressable
                onPress={requestSummary}
                hitSlop={6}
                accessibilityRole="button"
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 3, opacity: pressed ? 0.6 : 1 }]}
              >
                <SymbolView
                  name={
                    summaryState === 'failed'
                      ? { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' }
                      : { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }
                  }
                  size={11}
                  tintColor={summaryState === 'failed' ? c.danger : c.textMuted}
                />
                <Text style={[styles.metaLink, { color: summaryState === 'failed' ? c.danger : c.textMuted }]}>
                  {summaryState === 'failed' ? 'Retry' : 'Summary'}
                </Text>
              </Pressable>
            )}
          </View>

          {/* ─── AI summary ─── */}
          {showSummary && !!call.ai_details?.summary && (
            <View style={[styles.summaryBox, { backgroundColor: c.card, borderColor: c.cardBorder }]}>
              {call.ai_details.summary.split('|').map((item, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 6 }}>
                  <Text style={{ fontSize: 12, color: c.textMuted }}>•</Text>
                  <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '500', color: c.text }}>{item.trim()}</Text>
                </View>
              ))}
              {!!bookingAction && !!onBookingAction && (
                <Pressable
                  onPress={() => onBookingAction(bookingAction)}
                  style={({ pressed }) => ({
                    marginTop: 8,
                    borderRadius: 10,
                    paddingVertical: 9,
                    paddingHorizontal: 12,
                    backgroundColor: c.primary,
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
                    size={13}
                    tintColor="#fff"
                  />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>
                    {bookingAction.type === 'create_customer'
                      ? 'Create customer'
                      : bookingAction.type === 'add_address_and_book'
                        ? 'Add address & book'
                        : 'Create appointment'}
                  </Text>
                </Pressable>
              )}
              <Pressable onPress={() => onShowTranscription(call.id)} hitSlop={6} style={{ alignSelf: 'flex-end', marginTop: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: c.primary }}>Show all transcription</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>

      <CommentsSheet
        visible={!!commentsFrom}
        fromY={commentsFrom?.y}
        onClose={() => setCommentsFrom(null)}
        itemType="call"
        itemId={call.id}
        comments={call.comments || []}
        onCommentsChange={(comments) => onCommentsChange(call, comments)}
        isDark={isDark}
        // The call bubble has no width of its own (the player stretches), so give the copy one
        preview={<View style={{ width: 280 }}>{bubble()}</View>}
        align={isOutgoing ? 'right' : 'left'}
        time={`at ${formatDate(call.created_at, 'hh:mm A')}`}
        highlightCommentId={focusCommentId}
      />
    </View>
  );
}
