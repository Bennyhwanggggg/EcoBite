import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { WorldWebView } from '../bridge/WorldWebView';
import { HudChrome } from '../ui/HudChrome';

export default function HomeScreen() {
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <WorldWebView />
        <HudChrome />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#1a2e1f',
  },
});
