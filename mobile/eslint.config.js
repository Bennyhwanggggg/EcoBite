const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  ...expoConfig,
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'assets/world/**',
      'src/bridge/generatedWorldHtml.ts',
      '.expo/**',
      'world/dist/**',
    ],
  },
]);
