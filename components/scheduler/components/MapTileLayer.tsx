import React, { useEffect, useMemo, useRef } from 'react';
import { Image, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { MAPBOX_TOKEN } from '@/constants/Config';

/**
 * One zoom level of the map. Its content is laid out once, around (cx, cy), and never moves:
 * panning only shifts the layer. A new zoom is a new layer.
 */
export interface MapLayer {
  id: number;
  zoom: number;
  /** World pixels (at this zoom) that sit in the middle of the un-shifted layer */
  cx: number;
  cy: number;
  /** World pixels in the middle of the screen now — which tiles are needed */
  viewX: number;
  viewY: number;
}

/** What the gestures have done to the layer `layerId`; for any other layer it means nothing. */
export interface MapMotion {
  layerId: number;
  /** Settled shift, in the layer's own pixels */
  ox: number;
  oy: number;
  /** The drag in progress, in screen pixels */
  dx: number;
  dy: number;
  scale: number;
}

interface Props {
  layer: MapLayer;
  /** The layer on top. The older ones lie under it, aligned with it, while its tiles load. */
  current: MapLayer;
  motion: SharedValue<MapMotion>;
  width: number;
  height: number;
  isDark: boolean;
  onReady: (layerId: number) => void;
  /** Routes and markers — only for the current layer */
  children?: React.ReactNode;
}

export default function MapTileLayer({ layer, current, motion, width, height, isDark, onReady, children }: Props) {
  const isCurrent = layer.id === current.id;
  const currentId = current.id;
  // Where this layer's content is in the current layer's coordinates. For the current one it is
  // the identity; for one just replaced by a gesture, exactly what that gesture had left on screen.
  const alignScale = Math.pow(2, current.zoom - layer.zoom);
  const alignX = layer.cx * alignScale - current.cx;
  const alignY = layer.cy * alignScale - current.cy;

  const style = useAnimatedStyle(() => {
    const m = motion.value;
    const live = m.layerId === currentId;
    const scale = live ? m.scale : 1;
    const x = live ? m.dx + scale * m.ox : 0;
    const y = live ? m.dy + scale * m.oy : 0;
    return {
      transform: [{ translateX: x + scale * alignX }, { translateY: y + scale * alignY }, { scale: scale * alignScale }],
    };
  }, [currentId, alignScale, alignX, alignY]);

  return (
    <Animated.View pointerEvents={isCurrent ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, style]}>
      <Tiles layer={layer} width={width} height={height} isDark={isDark} onReady={onReady} />
      {children}
    </Animated.View>
  );
}

const Tiles = React.memo(function Tiles({ layer, width, height, isDark, onReady }: Pick<Props, 'layer' | 'width' | 'height' | 'isDark' | 'onReady'>) {
  const tileZoom = Math.max(2, Math.min(17, Math.floor(layer.zoom)));
  const tilePx = 256 * Math.pow(2, layer.zoom - tileZoom);

  const tiles = useMemo(() => {
    if (!MAPBOX_TOKEN || !width || !height) return [];
    const n = Math.pow(2, tileZoom);
    const left = layer.viewX - width / 2;
    const top = layer.viewY - height / 2;
    const minTx = Math.floor(left / tilePx) - 1;
    const maxTx = Math.floor((left + width) / tilePx) + 1;
    const minTy = Math.max(0, Math.floor(top / tilePx) - 1);
    const maxTy = Math.min(n - 1, Math.floor((top + height) / tilePx) + 1);
    const styleId = isDark ? 'mapbox/dark-v11' : 'mapbox/streets-v12';

    const list: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      const wrappedTx = ((tx % n) + n) % n;
      for (let ty = minTy; ty <= maxTy; ty++) {
        list.push({
          key: `${styleId}-${tileZoom}-${tx}-${ty}`,
          url: `https://api.mapbox.com/styles/v1/${styleId}/tiles/256/${tileZoom}/${wrappedTx}/${ty}@2x?access_token=${MAPBOX_TOKEN}`,
          left: tx * tilePx - layer.cx + width / 2,
          top: ty * tilePx - layer.cy + height / 2,
        });
      }
    }
    return list;
  }, [width, height, tileZoom, tilePx, layer.cx, layer.cy, layer.viewX, layer.viewY, isDark]);

  // Ready once the tiles still on the map have all loaded (or failed)
  const done = useRef(new Set<string>());
  const checkReady = () => {
    if (tiles.length > 0 && tiles.every((t) => done.current.has(t.key))) onReady(layer.id);
  };
  // Some of the awaited tiles may have just been panned away
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(checkReady, [tiles]);

  return (
    <>
      {tiles.map((t) => (
        <Image
          key={t.key}
          source={{ uri: t.url }}
          style={{ position: 'absolute', left: t.left, top: t.top, width: tilePx + 0.5, height: tilePx + 0.5 }}
          fadeDuration={0}
          onLoadEnd={() => {
            done.current.add(t.key);
            checkReady();
          }}
        />
      ))}
    </>
  );
});
