import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

type Props = {
  colors: string[];
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/**
 * Lightweight stacked washes — avoids an extra native gradient dependency.
 * Good enough for title atmosphere on mid-tier phones.
 */
export function LinearGradientish({ colors, style, children }: Props) {
  const stops = colors.length >= 2 ? colors : ['#D7E8F2', '#1E4A5C'];
  return (
    <View style={[styles.base, style]}>
      {stops.map((color, index) => (
        <View
          key={`${color}-${index}`}
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: color,
              opacity: index === 0 ? 1 : 0.55 / index,
              top: `${(index / Math.max(stops.length - 1, 1)) * 40}%`,
            },
          ]}
        />
      ))}
      {/* Soft canopy suggestion */}
      <View pointerEvents="none" style={styles.canopy} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
    backgroundColor: '#B8D4C8',
  },
  canopy: {
    position: 'absolute',
    left: -40,
    right: -40,
    bottom: -20,
    height: '42%',
    borderTopLeftRadius: 180,
    borderTopRightRadius: 180,
    backgroundColor: 'rgba(47, 107, 79, 0.35)',
  },
});
