import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';

interface Props {
  width?: number;
  color: string;
  trackColor: string;
}

/** Flat loading bar with no progress: a segment runs left to right (same as the web's animate-indeterminate-bar) */
export default function IndeterminateBar({ width = 96, color, trackColor }: Props) {
  const progress = useRef(new Animated.Value(0)).current;
  const segment = width * 0.4;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-segment, width] });

  return (
    <View style={{ width, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: trackColor }}>
      <Animated.View style={{ width: segment, height: 3, borderRadius: 2, backgroundColor: color, transform: [{ translateX }] }} />
    </View>
  );
}
