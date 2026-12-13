import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import { formatDate } from '@/components/scheduler/utils/TimeHelper';
import { useToast } from '@/context/ToastContext';
import { linkify } from '@/utils/linkify';
import AudioPlayer from './AudioPlayer';
import { callsPalette, callsStyles as styles } from './styles';
import { ICall, ICallComment } from './types';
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

export default function CallItem({ call, isDark, onCommentsChange, onShowTranscription, onRequestSummary, focusKey, focusCommentId }: Props) {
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SymbolView name={{ ios: 'phone.down.fill', android: 'phone_missed', web: 'phone_missed' }} size={18} tintColor={isOutgoing ? '#FECACA' : c.danger} />
          <Text style={{ fontSize: 14, fontWeight: '700', color: isOutgoing ? '#FECACA' : c.danger }}>{isVoicemail ? 'Missed call · voicemail' : 'Missed call'}</Text>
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
        <View style={{ maxWidth: '92%', minWidth: 240 }}>
          {!!actorLabel && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: isOutgoing ? 'flex-end' : 'flex-start', gap: 6, marginBottom: 4 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: actorColor || c.textMuted }} />
              <Text style={{ fontSize: 11, color: c.textMuted }} numberOfLines={1}>{actorLabel}</Text>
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

          {/* ─── Meta row: time · summary ─── */}
          <View style={[styles.bubbleMeta, { flexDirection: isOutgoing ? 'row-reverse' : 'row' }]}>
            <View style={{ flexDirection: isOutgoing ? 'row-reverse' : 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <TimeWithDate date={call.created_at} time={`at ${formatDate(call.created_at, 'hh:mm A')}`} style={[styles.metaText, { color: c.textFaint }]} />
              {!!hangupLabel && <Text style={[styles.metaText, { color: c.textFaint }]}>· {hangupLabel}</Text>}
              <CommentsBadge count={commentsCount} active={!!commentsFrom} c={c} onPress={openComments} />
            </View>
            {summaryState === 'ready' && (
              <Pressable
                onPress={() => setShowSummary((v) => !v)}
                hitSlop={6}
              >
                <Text style={[styles.metaLink, { color: showSummary ? c.primary : c.textMuted }]}>Call summary</Text>
              </Pressable>
            )}
            {summaryLoading && (
              <View accessibilityRole="progressbar" accessibilityLabel="Generating call summary" style={{ alignItems: isOutgoing ? 'flex-start' : 'flex-end', gap: 4 }}>
                <Text style={[styles.metaText, { color: c.textMuted }]}>Generating summary…</Text>
                <IndeterminateBar color={c.primary} trackColor={c.primaryMuted} />
              </View>
            )}
            {summaryRequestable && (
              // Shrinks and wraps: next to the time and comments badge a narrow screen has little room
              <View style={{ flexShrink: 1, flexDirection: isOutgoing ? 'row-reverse' : 'row', flexWrap: 'wrap', justifyContent: isOutgoing ? 'flex-start' : 'flex-end', alignItems: 'center', columnGap: 6 }}>
                {summaryState === 'failed' && <Text style={[styles.metaText, { color: c.danger, fontWeight: '600' }]}>Summary failed</Text>}
                <Pressable onPress={requestSummary} hitSlop={6} accessibilityRole="button">
                  <Text style={[styles.metaLink, { color: c.primary }]}>Request call summary</Text>
                </Pressable>
              </View>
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
