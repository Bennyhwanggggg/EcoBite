const { withPodfileProperties } = require('expo/config-plugins');

// The official ONNX CocoaPods CDN is unavailable. Use Microsoft's pinned
// iOS framework from NuGet through CocoaPods' regular download cache.
module.exports = function withMealRuntime(config) {
  return withPodfileProperties(config, (config) => {
    const pods = JSON.parse(config.modResults['apple.extraPods'] ?? '[]');
    const runtime = {
      name: 'EcoBiteOnnxRuntime',
      podspec: '../modules/meal-recognition/ios/EcoBiteOnnxRuntime.podspec',
    };
    config.modResults['apple.extraPods'] = JSON.stringify([
      ...pods.filter((pod) => pod.name !== runtime.name),
      runtime,
    ]);
    return config;
  });
};
