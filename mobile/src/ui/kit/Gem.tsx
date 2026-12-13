import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';

import type { ToneName } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';

type Props = {
  tone?: ToneName;
  size?: number;
  /** An icon, drawn in the gem's own icon colour. */
  children?: (iconColor: string) => ReactNode;
};

/**
 * A faceted low-poly token that holds an icon: the emblem shape of the app.
 * Bevelled facets run light at the top to dark at the bottom around a flat face.
 */
export function Gem({ tone = 'good', size = 40, children }: Props) {
  const { colors } = useTheme();
  const shades = colors.gem[tone];
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Polygon points="24,1 44,12.5 44,35.5 24,47 4,35.5 4,12.5" fill={shades.mid} />
        <Polygon points="24,1 44,12.5 37,16.5 24,9" fill={shades.light} />
        <Polygon points="4,12.5 24,1 24,9 11,16.5" fill={shades.light} fillOpacity={0.72} />
        <Polygon points="44,12.5 44,35.5 37,31.5 37,16.5" fill={shades.dark} fillOpacity={0.45} />
        <Polygon points="44,35.5 24,47 24,39 37,31.5" fill={shades.dark} />
        <Polygon points="24,47 4,35.5 11,31.5 24,39" fill={shades.dark} fillOpacity={0.78} />
      </Svg>
      {children ? (
        <View style={styles.icon}>
          {children(shades.icon)}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
