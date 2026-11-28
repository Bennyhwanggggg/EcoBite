import { StyleSheet, Text, View } from 'react-native';

/** Native chrome stub — diet / food / health / insights sheets land here later. */
export function HudChrome() {
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <Text style={styles.brand}>EcoBite</Text>
      <Text style={styles.hint}>World loading · mock attribute UI later</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 56,
    left: 20,
    right: 20,
  },
  brand: {
    color: '#f4f7f2',
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 0.5,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  hint: {
    marginTop: 4,
    color: 'rgba(244,247,242,0.75)',
    fontSize: 13,
  },
});
