import React, { memo, useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { callsPalette } from '@/components/calls/styles';
import { PersonAvatar } from './ChatAvatar';
import EntityCard from './EntityCard';
import MessageTicks from './MessageTicks';
import ReactionChips from './ReactionChips';
import { CHAT_REACTIONS, reactionOf } from './reactions';
import TaskMessageCard from './TaskMessageCard';
import { isReadByPeer, messagePreview, NameLookup, systemText, timeOfDay } from './helpers';
import type { ChatAttachment, ChatConversation, ChatMessage, ChatReactionCode } from './types';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, Extrapolation, interpolate, interpolateColor, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { linkify } from '@/utils/linkify';
import HoldableBubble, { type BubbleAction } from '@/components/calls/HoldableBubble';
import TimeWithDate from '@/components/TimeWithDate';

/** How far left (px) a message must be swiped to reply to it; past it the bubble moves slower, up to MAX. */
const REPLY_SWIPE = 60;
const REPLY_SWIPE_MAX = 90;
/** How long the highlight takes to fade in — and, the same, to fade out. */
export const HIGHLIGHT_FADE_MS = 600;

interface Props {
  message: ChatMessage;
  conversation: ChatConversation;
  myUserId: number;
  name: NameLookup;
  /** First in a run of one author's messages — show the name and avatar. */
  startsRun: boolean;
  highlighted?: boolean;
  c: (typeof callsPalette)['light'];
  /** Long-press menu of a message (copy, delete…) — shown in our own menu over the dimmed chat */
  getActions: (message: ChatMessage) => BubbleAction[];
  isDark: boolean;
  /** Swipe the message to the left to reply to it. */
  onReply: (message: ChatMessage) => void;
  /** A reaction picked in the long-press menu or tapped under the message: set, change or remove mine. */
  onReact: (message: ChatMessage, code: ChatReactionCode) => void;
  /** Tap on the quote of a reply — scroll to the quoted message. */
  onQuotePress?: (messageId: number) => void;
  onOpenPhoto: (photos: ChatAttachment[], index: number) => void;
  onRetry: (message: ChatMessage) => void;
  onDiscard: (message: ChatMessage) => void;
}

function Photos({ photos, onOpen, onLongPress }: { photos: ChatAttachment[]; onOpen: (index: number) => void; onLongPress: () => void }) {
  if (photos.length === 1) {
    const p = photos[0];
    const ratio = p.width && p.height ? p.width / p.height : 4 / 3;
    const w = 230;
    return (
      <Pressable onPress={() => onOpen(0)} onLongPress={onLongPress}>
        <Image source={{ uri: p.url }} style={{ width: w, height: Math.min(Math.max(w / ratio, 120), 320), borderRadius: 10, backgroundColor: '#0002' }} />
      </Pressable>
    );
  }
  return (
    <View style={{ width: 230, flexDirection: 'row', flexWrap: 'wrap', gap: 3 }}>
      {photos.slice(0, 4).map((p, i) => (
        <Pressable key={p.id} onPress={() => onOpen(i)} onLongPress={onLongPress}>
          <Image source={{ uri: p.url }} style={{ width: 113, height: 113, borderRadius: 8, backgroundColor: '#0002' }} />
          {i === 3 && photos.length > 4 && (
            <View style={{ position: 'absolute', inset: 0, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800' }}>+{photos.length - 4}</Text>
            </View>
          )}
        </Pressable>
      ))}
    </View>
  );
}

/** One line of the chat: a bubble with text / photos / card, time and ticks below it. */
function MessageItem(props: Props) {
  const { message, name, c } = props;
  if (message.type === 'system') {
    return <Text style={{ textAlign: 'center', fontSize: 12, color: c.textFaint, marginVertical: 8, paddingHorizontal: 24 }}>{systemText(message.body, name)}</Text>;
  }
  // A separate component so the swipe's hooks aren't skipped for system lines
  return <UserMessage {...props} />;
}

function UserMessage({ message, conversation, myUserId, name, startsRun, highlighted, c, getActions, isDark, onReply, onReact, onQuotePress, onOpenPhoto, onRetry, onDiscard }: Props) {

  const mine = message.sender_id === myUserId;
  const isGroup = conversation.type === 'group';
  const showAuthor = isGroup && !mine && startsRun;
  const failed = message.send_status === 'failed';
  const sending = message.send_status === 'sending';
  const read = mine && !isGroup && !message.send_status && isReadByPeer(conversation, message, myUserId);
  const fg = mine ? c.bubbleOutText : c.bubbleInText;
  const sender = conversation.members.find((m) => m.id === message.sender_id);
  const hasMedia = !message.deleted && (message.attachments.length > 0 || !!message.entity);
  const isTaskCard = message.is_task && !message.deleted;
  const isInProgressTask = isTaskCard && message.task_status === 'in_progress';

  const canReact = !message.deleted && !message.send_status;
  const myReaction = reactionOf(message.reactions, myUserId);
  const react = (code: ChatReactionCode) => onReact(message, code);
  const reactions = canReact
    ? CHAT_REACTIONS.map(({ code, emoji, label }) => ({ key: code, emoji, label, selected: code === myReaction, onPress: () => react(code) }))
    : undefined;

  // ─── Swipe left to reply (deleted and not-yet-sent messages can't be replied to) ───
  const canReply = !message.deleted && !message.send_status;
  const dragX = useSharedValue(0);
  const passed = useSharedValue(false);
  const reply = () => onReply(message);
  const swipe = Gesture.Pan()
    .enabled(canReply)
    // Only a leftward drag starts it; a vertical one stays with the list's scrolling.
    .activeOffsetX(-12)
    .failOffsetY([-10, 10])
    .onUpdate((e) => {
      const x = Math.min(0, e.translationX);
      dragX.value = x > -REPLY_SWIPE ? x : -REPLY_SWIPE - Math.min(REPLY_SWIPE_MAX - REPLY_SWIPE, (-x - REPLY_SWIPE) * 0.35);
      passed.value = x <= -REPLY_SWIPE;
    })
    .onEnd(() => {
      if (passed.value) runOnJS(reply)();
    })
    .onFinalize(() => {
      passed.value = false;
      dragX.value = withSpring(0, { damping: 18, stiffness: 240, mass: 0.6 });
    });
  // Highlight (jump from a reply's quote or a link): fades in slowly, then out at the same pace
  const glow = useSharedValue(highlighted ? 1 : 0);
  useEffect(() => {
    glow.value = withTiming(highlighted ? 1 : 0, { duration: HIGHLIGHT_FADE_MS, easing: Easing.inOut(Easing.quad) });
  }, [highlighted]);
  const glowColor = c.warning + '40';
  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }],
    backgroundColor: interpolateColor(glow.value, [0, 1], ['transparent', glowColor]),
  }));
  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(-dragX.value, [12, REPLY_SWIPE], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(-dragX.value, [12, REPLY_SWIPE], [0.5, 1], Extrapolation.CLAMP) }],
  }));

  return (
    <GestureDetector gesture={swipe}>
      <View>
        {/* Reply arrow, revealed on the right as the message slides left */}
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', right: 4, top: 0, bottom: 18, justifyContent: 'center' }, iconStyle]}>
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.inputBg, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name={{ ios: 'arrowshape.turn.up.left.fill', android: 'reply', web: 'reply' }} size={15} tintColor={c.textMuted} />
          </View>
        </Animated.View>
        <Animated.View
          style={[
            rowStyle,
            {
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: 6,
              justifyContent: mine ? 'flex-end' : 'flex-start',
              // Padding (not just margin) so neighbouring messages breathe and the highlight has room around the bubble
              marginTop: startsRun ? 6 : 0,
              paddingVertical: 3,
              paddingHorizontal: 4,
              borderRadius: 12,
            },
          ]}
        >
          {/* Keep the avatar column even without an avatar so a run lines up */}
          {isGroup && !mine && <View style={{ width: 30, marginBottom: 18 }}>{startsRun && <PersonAvatar name={name(message.sender_id)} color={sender?.color} size={30} />}</View>}

          <View style={{ width: isInProgressTask ? '92%' : undefined, maxWidth: isInProgressTask ? '92%' : isTaskCard ? '84%' : '78%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
            {showAuthor && <Text style={{ fontSize: 12, fontWeight: '700', color: sender?.color || c.textMuted, marginBottom: 2, marginLeft: 4 }}>{name(message.sender_id)}</Text>}

            <HoldableBubble
              align={mine ? 'right' : 'left'}
              isDark={isDark}
              actions={getActions(message)}
              reactions={reactions}
              style={isInProgressTask ? { width: '100%' } : undefined}
              renderBubble={(onLongPress) =>
                isTaskCard ? (
                  <TaskMessageCard
                    message={message}
                    conversation={conversation}
                    myUserId={myUserId}
                    name={name}
                    c={c}
                    isDark={isDark}
                    onLongPress={onLongPress}
                    onQuotePress={onQuotePress}
                    renderPhotos={(photos, lp) => <Photos photos={photos} onOpen={(i) => onOpenPhoto(photos, i)} onLongPress={lp} />}
                  />
                ) : (
                  <View
                    style={{
                      borderRadius: 16,
                      borderBottomRightRadius: mine && startsRun ? 4 : 16,
                      borderBottomLeftRadius: !mine && startsRun ? 4 : 16,
                      paddingHorizontal: hasMedia ? 4 : 12,
                      paddingVertical: hasMedia ? 4 : 8,
                      backgroundColor: mine ? c.bubbleOut : c.bubbleIn,
                      borderWidth: mine ? 0 : StyleSheet.hairlineWidth,
                      borderColor: c.bubbleInBorder,
                      opacity: failed ? 0.7 : 1,
                      gap: 4,
                    }}
                  >
                    {message.reply_to && (
                      <Pressable
                        onPress={() => message.reply_to && onQuotePress?.(message.reply_to.id)}
                        onLongPress={onLongPress}
                        accessibilityRole="button"
                        accessibilityLabel="Go to the original message"
                        style={({ pressed }) => ({
                          borderLeftWidth: 2,
                          borderLeftColor: mine ? 'rgba(255,255,255,0.7)' : c.primary,
                          paddingLeft: 8,
                          paddingVertical: 2,
                          margin: hasMedia ? 6 : 0,
                          marginBottom: 2,
                          opacity: pressed ? 0.6 : 1,
                        })}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: fg }}>{name(message.reply_to.sender_id)}</Text>
                        <Text style={{ fontSize: 12, color: fg, opacity: 0.8 }} numberOfLines={2}>
                          {messagePreview(message.reply_to, name)}
                        </Text>
                      </Pressable>
                    )}
                    {message.deleted ? (
                      <Text style={{ fontSize: 14, fontStyle: 'italic', color: fg, opacity: 0.7 }}>Message deleted</Text>
                    ) : (
                      <>
                        {message.attachments.length > 0 && <Photos photos={message.attachments} onOpen={(i) => onOpenPhoto(message.attachments, i)} onLongPress={onLongPress} />}
                        {message.entity && <EntityCard entity={message.entity} c={c} onLongPress={onLongPress} />}
                        {!!message.body && <Text style={{ fontSize: 15, lineHeight: 20, color: fg, paddingHorizontal: hasMedia ? 8 : 0, paddingBottom: hasMedia ? 4 : 0 }}>{linkify(message.body, 'b', onLongPress)}</Text>}
                      </>
                    )}
                  </View>
                )
              }
            />

            {!message.deleted && <ReactionChips reactions={message.reactions} myUserId={myUserId} name={name} c={c} onPick={react} />}

            {/* Time and ticks under the bubble, no background — as on the web */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2, paddingHorizontal: 4 }}>
              <TimeWithDate date={message.created_at} time={timeOfDay(message.created_at)} style={{ fontSize: 11, color: c.textFaint }} />
              {mine && sending && <SymbolView name={{ ios: 'clock', android: 'schedule', web: 'schedule' }} size={10} tintColor={c.textFaint} />}
              {mine && !message.send_status && !isGroup && (
                <MessageTicks double={read} color={read ? c.primary : c.textFaint} />
              )}
            </View>

            {failed && (
              <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 4, marginTop: 2 }}>
                <Text style={{ fontSize: 12, color: c.danger }}>Not sent</Text>
                <Pressable onPress={() => onRetry(message)} hitSlop={8}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: c.primary }}>Retry</Text>
                </Pressable>
                <Pressable onPress={() => onDiscard(message)} hitSlop={8}>
                  <Text style={{ fontSize: 12, color: c.textMuted }}>Remove</Text>
                </Pressable>
              </View>
            )}
          </View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

export default memo(MessageItem);
