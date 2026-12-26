const { AndroidConfig, withGradleProperties } = require('expo/config-plugins');

module.exports = function withWorkoutSync(config) {
  return withGradleProperties(config, (config) => {
    AndroidConfig.BuildProperties.updateAndroidBuildProperty(
      config.modResults,
      'android.minSdkVersion',
      '26',
    );
    return config;
  });
};
