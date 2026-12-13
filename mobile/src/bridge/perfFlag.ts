/**
 * Log-only world frame readout.
 * The installed app loads the world as an inline HTML string, so `?perf=1`
 * never reaches the page. Metro and the release bundle inline
 * `EXPO_PUBLIC_ECOBITE_PERF` into the shell. Set it to `1` for a measurement
 * build, including a release APK. Builds that leave it unset stay silent.
 * The readout only writes `EcoBitePerf` lines; it does not change the world.
 */
export function isEcobitePerfEnabled(
  env: string | undefined = process.env.EXPO_PUBLIC_ECOBITE_PERF,
  _dev: boolean = typeof __DEV__ === 'boolean' ? __DEV__ : false,
): boolean {
  return env === '1';
}

/**
 * One line, inlined into the release bundle. Launch prints it once.
 * `inspect-android-perf-apk.mjs` searches the APK for the same text.
 * Both full strings are written so a minified release bundle keeps only the
 * branch for the flag it was built with.
 */
export const ECOBITE_PERF_BUILD_MARKER =
  process.env.EXPO_PUBLIC_ECOBITE_PERF === '1'
    ? 'EcoBitePerf build enabled=1'
    : 'EcoBitePerf build enabled=0';

export function logEcobitePerfBuild(): void {
  console.info(ECOBITE_PERF_BUILD_MARKER);
}

/**
 * Calls `window.__ecobitePerf.setEnabled(true)` once the world bundle has
 * assigned it. Injected by the WebView bridge, not by the world URL.
 * WebView `injectedJavaScript` expects a trailing truthy value.
 */
export const ECOBITE_PERF_ENABLE_JS = `
(function () {
  var tries = 0;
  function enable() {
    try {
      var perf = window.__ecobitePerf;
      if (perf && typeof perf.setEnabled === 'function') {
        perf.setEnabled(true);
        return;
      }
    } catch (e) {}
    tries += 1;
    if (tries < 80) setTimeout(enable, 50);
  }
  enable();
})();
true;
`;
