import React, { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { callsPalette } from './styles';

export interface BubbleAction {
  key: string;
  label: string;
  icon: SymbolViewProps['name'];
  onPress: () => void;
  destructive?: boolean;
}

/** An emoji in the row above the lifted bubble. */
export interface BubbleReaction {
  key: string;
  emoji: string;
  label: string;
  selected: boolean;
  onPress: () => void;
}

/** Lets the owner find the bubble on screen — e.g. to open the comments sheet from its place. */
export interface HoldableBubbleHandle {
  measure: (callback: (y: number) => void) => void;
}

interface Props {
  /**
   * Draws the bubble. Called twice: in the timeline and as the lifted copy above the menu.
   * `onLongPress` is for pressable bits inside the bubble (links) so holding them opens the menu too.
   */
  renderBubble: (onLongPress: () => void) => React.ReactNode;
  actions: BubbleAction[];
  /** Emoji row shown above the bubble while its menu is open (staff chat). */
  reactions?: BubbleReaction[];
  /** Which edge the menu lines up with — the bubble's side of the timeline. */
  align: 'left' | 'right';
  isDark: boolean;
  style?: StyleProp<ViewStyle>;
}

const HOLD_MS = 380;
const PRESSED_SCALE = 0.96;
const ROW_HEIGHT = 46;
const MENU_PADDING = 6;
const MENU_WIDTH = 230;
const GAP = 8;
const REACTION_SIZE = 40;
const REACTIONS_PADDING = 5;

type Anchor = { x: number; y: number; width: number; height: number };

interface BubbleMenuPortalValue {
  setOverlay: (node: React.ReactNode) => void;
  measureOrigin: (cb: (ox: number, oy: number) => void) => void;
}

const BubbleMenuPortalContext = createContext<BubbleMenuPortalValue | null>(null);

/**
 * Allows HoldableBubble to render its lifted menu inside an existing <Modal>
 * (iOS drops a second stacked <Modal> silently).
 */
export function BubbleMenuPortalProvider({ children }: { children: React.ReactNode }) {
  const rootRef = useRef<View>(null);
  const [overlay, setOverlay] = useState<React.ReactNode>(null);

  const measureOrigin = useCallback((cb: (ox: number, oy: number) => void) => {
    if (!rootRef.current) return cb(0, 0);
    rootRef.current.measureInWindow((rx, ry) => cb(rx || 0, ry || 0));
  }, []);

  const value = useMemo(() => ({ setOverlay, measureOrigin }), [measureOrigin]);

  return (
    <BubbleMenuPortalContext.Provider value={value}>
      <View ref={rootRef} collapsable={false} style={{ flex: 1 }}>
        {children}
        {overlay}
      </View>
    </BubbleMenuPortalContext.Provider>
  );
}

/**
 * A bubble (Calls SMS / call, chat message) with its own context menu on a long press:
 * while the finger is held the bubble sinks a little, so it's clear something is about
 * to happen; then the screen dims and blurs, the bubble is lifted above it in place,
 * and a menu card appears under it (or above, when there's no room).
 */
export default forwardRef<HoldableBubbleHandle, Props>(function HoldableBubble({ renderBubble, actions, reactions, align, isDark, style }, handle) {
  const portal = useContext(BubbleMenuPortalContext);
  const ref = useRef<View>(null);
  useImperativeHandle(handle, () => ({
    measure: (callback) => (ref.current ? ref.current.measureInWindow((_x, y) => callback(y)) : callback(NaN)),
  }));
  const size = useRef({ width: 0, height: 0 });
  const pressScale = useSharedValue(1);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  const hasMenu = actions.length > 0 || !!reactions?.length;
  const open = useCallback(() => {
    if (!hasMenu) return;
    ref.current?.measureInWindow((x, y, w, h) => {
      // The bubble is scaled down right now; the copy must have its real size, centred the same way.
      const width = size.current.width || w;
      const height = size.current.height || h;
      const ax = x + (w - width) / 2;
      const ay = y + (h - height) / 2;
      if (portal) {
        portal.measureOrigin((ox, oy) => {
          setAnchor({ x: ax - ox, y: ay - oy, width, height });
        });
      } else {
        setAnchor({ x: ax, y: ay, width, height });
      }
    });
  }, [hasMenu, portal]);

  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: pressScale.value }] }));

  useEffect(() => {
    if (!portal) return;
    if (!anchor) {
      portal.setOverlay(null);
      return;
    }
    portal.setOverlay(
      <BubbleMenu
        anchor={anchor}
        align={align}
        actions={actions}
        reactions={reactions}
        isDark={isDark}
        bubble={renderBubble(() => {})}
        useModal={false}
        onClosed={() => setAnchor(null)}
      />,
    );
  }, [portal, anchor, align, actions, reactions, isDark, renderBubble]);

  useEffect(() => {
    if (!portal) return;
    return () => portal.setOverlay(null);
  }, [portal]);

  return (
    <>
      <Animated.View
        ref={ref}
        collapsable={false}
        onLayout={(e) => (size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        // The original hides while its lifted copy is shown over the dimmed screen.
        style={[style, pressStyle, anchor && { opacity: 0 }]}
      >
        <Pressable
          onPressIn={() => {
            if (!hasMenu) return; // nothing to open — don't pretend it's pressable
            // A short delay so just scrolling past doesn't make bubbles twitch.
            pressScale.value = withDelay(90, withTiming(PRESSED_SCALE, { duration: HOLD_MS - 90, easing: Easing.out(Easing.quad) }));
          }}
          onPressOut={() => {
            pressScale.value = withSpring(1, { damping: 14, stiffness: 260, mass: 0.6 });
          }}
          onLongPress={open}
          delayLongPress={HOLD_MS}
        >
          {renderBubble(open)}
        </Pressable>
      </Animated.View>

      {!portal && anchor && <BubbleMenu anchor={anchor} align={align} actions={actions} reactions={reactions} isDark={isDark} bubble={renderBubble(() => {})} onClosed={() => setAnchor(null)} />}
    </>
  );
});

function BubbleMenu({
  anchor,
  align,
  actions,
  reactions = [],
  isDark,
  bubble,
  useModal = true,
  onClosed,
}: {
  anchor: Anchor;
  align: 'left' | 'right';
  actions: BubbleAction[];
  reactions?: BubbleReaction[];
  isDark: boolean;
  bubble: React.ReactNode;
  useModal?: boolean;
  onClosed: () => void;
}) {
  const c = isDark ? callsPalette.dark : callsPalette.light;
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const progress = useSharedValue(0);
  const closing = useRef(false);

  // ─── Where everything goes: the bubble stays where it was unless the menu doesn't fit ───
  const menuH = actions.length ? actions.length * ROW_HEIGHT + MENU_PADDING * 2 : 0;
  // The emoji row must fit in one line even on the narrowest phone.
  const reactionSize = Math.min(REACTION_SIZE, Math.floor((screenW - 24 - REACTIONS_PADDING * 2) / Math.max(1, reactions.length)));
  const reactionsW = reactionSize * reactions.length + REACTIONS_PADDING * 2;
  const reactionsH = reactions.length ? reactionSize + REACTIONS_PADDING * 2 : 0;
  // Room for the emoji row is kept above the bubble, so it never slides under the status bar.
  const topLimit = insets.top + 12 + (reactionsH ? reactionsH + GAP : 0);
  const bottomLimit = screenH - insets.bottom - 12;
  const previewH = Math.min(anchor.height, Math.max(80, bottomLimit - topLimit - menuH - GAP));
  let top = anchor.y;
  if (top + previewH + GAP + menuH > bottomLimit) top = bottomLimit - menuH - GAP - previewH;
  if (top < topLimit) top = topLimit;
  const menuTop = top + previewH + GAP;
  const menuW = Math.min(MENU_WIDTH, screenW - 24);
  const menuX = align === 'right' ? Math.min(screenW - 12 - menuW, anchor.x + anchor.width - menuW) : Math.max(12, anchor.x);
  const reactionsX = Math.max(12, Math.min(screenW - 12 - reactionsW, align === 'right' ? anchor.x + anchor.width - reactionsW : anchor.x));
  const shiftY = anchor.y - top; // how far the bubble moves to make room

  useEffect(() => {
    progress.value = withSpring(1, { damping: 18, stiffness: 220, mass: 0.7 });
  }, [progress]);

  // iOS can't present a Modal while another one is still going away: an action that opens one
  // (the comments sheet) silently did nothing. So actions run only once the menu is fully gone.
  const pending = useRef<(() => void) | undefined>(undefined);
  const [visible, setVisible] = useState(true);
  const done = useRef(false);
  const afterDismiss = () => {
    if (done.current) return;
    done.current = true;
    onClosed();
    pending.current?.();
  };
  const finish = () => {
    if (useModal && Platform.OS === 'ios') {
      setVisible(false); // → onDismiss below
      setTimeout(afterDismiss, 600); // in case onDismiss never comes
    } else {
      afterDismiss();
    }
  };
  const close = (after?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    pending.current = after;
    progress.value = withTiming(0, { duration: 160 }, (finished) => {
      if (finished) runOnJS(finish)();
    });
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, progress.value) }));
  const previewStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: shiftY * (1 - progress.value) }, { scale: PRESSED_SCALE + (1 - PRESSED_SCALE) * progress.value }],
  }));
  const menuStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value),
    transform: [{ translateY: -10 * (1 - progress.value) }, { scale: 0.85 + 0.15 * progress.value }],
  }));

  const reactionsStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value),
    transform: [{ translateY: 10 * (1 - progress.value) }, { scale: 0.85 + 0.15 * progress.value }],
  }));

  const content = (
    <>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Close menu">
        <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
          <BlurView intensity={22} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.28)' }]} />
        </Animated.View>
      </Pressable>

      {/* The lifted bubble — just a picture of it, taps go to the backdrop */}
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', top, left: anchor.x, width: anchor.width, height: previewH, overflow: 'hidden' }, previewStyle]}
      >
        {bubble}
      </Animated.View>

      {reactions.length > 0 && (
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: top - GAP - reactionsH,
              left: reactionsX,
              width: reactionsW,
              height: reactionsH,
              padding: REACTIONS_PADDING,
              flexDirection: 'row',
              borderRadius: reactionsH / 2,
              backgroundColor: c.card,
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 10,
              transformOrigin: align === 'right' ? 'bottom right' : 'bottom left',
            },
            reactionsStyle,
          ]}
        >
          {reactions.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => close(r.onPress)}
              accessibilityRole="button"
              accessibilityLabel={r.label}
              accessibilityState={{ selected: r.selected }}
              style={({ pressed }) => ({
                width: reactionSize,
                height: reactionSize,
                borderRadius: reactionSize / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: r.selected ? c.primary + '33' : 'transparent',
                transform: [{ scale: pressed ? 1.25 : 1 }],
              })}
            >
              {/* Fixed size: with large system fonts the emoji would not fit the row */}
              <Text allowFontScaling={false} style={{ fontSize: Math.round(reactionSize * 0.62) }}>
                {r.emoji}
              </Text>
            </Pressable>
          ))}
        </Animated.View>
      )}

      {actions.length > 0 && (
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: menuTop,
              left: menuX,
              width: menuW,
              paddingVertical: MENU_PADDING,
              borderRadius: 14,
              backgroundColor: c.card,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: c.cardBorder,
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 10,
              transformOrigin: align === 'right' ? 'top right' : 'top left',
            },
            menuStyle,
          ]}
        >
          {actions.map((a, i) => (
            <Pressable
              key={a.key}
              onPress={() => close(a.onPress)}
              style={({ pressed }) => ({
                height: ROW_HEIGHT,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 14,
                backgroundColor: pressed ? c.inputBg : 'transparent',
                borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: c.cardBorder,
              })}
            >
              <SymbolView name={a.icon} size={18} tintColor={a.destructive ? c.danger : c.textMuted} />
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: a.destructive ? c.danger : c.text }}>{a.label}</Text>
            </Pressable>
          ))}
        </Animated.View>
      )}
    </>
  );

  if (!useModal) {
    return (
      <View style={[StyleSheet.absoluteFill, { zIndex: 9999 }]} pointerEvents="box-none">
        {content}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => close()}
      onDismiss={afterDismiss}
    >
      {content}
    </Modal>
  );
}
