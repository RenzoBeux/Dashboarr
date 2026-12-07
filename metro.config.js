const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

// Keep React Native's fetch. Since SDK 56 Expo installs expo/fetch as the
// global fetch, which bypasses the networking stack our insecure-tls module
// hooks (RCTHTTPRequestHandler on iOS, OkHttpClientProvider on Android), so
// hosts with a self-signed certificate would stop working. The flag is
// inlined at bundle time; setting it here covers every bundling path (dev
// server, expo export, the Gradle/Xcode embed step) because Metro's
// transform workers inherit this process's environment.
process.env.EXPO_PUBLIC_USE_RN_FETCH ??= "1";

const config = getDefaultConfig(__dirname);

// react-native-svg-transformer: import SVGs as React components.
config.transformer = {
  ...config.transformer,
  babelTransformerPath: require.resolve("react-native-svg-transformer/expo"),
};
config.resolver = {
  ...config.resolver,
  assetExts: config.resolver.assetExts.filter((ext) => ext !== "svg"),
  sourceExts: [...config.resolver.sourceExts, "svg"],
};

// inlineRem: false — keep `rem` values as runtime descriptors instead of
// statically multiplying by 14 at compile time. This is what makes the
// UI Scale (accessibility) feature actually work: every rem-based class
// (text-sm, p-4, w-14, gap-3, etc.) re-resolves against the live rem value
// when `rem.set(...)` is called from UiScaleBridge in app/_layout.tsx.
// With the default inlineRem=14, those classes get baked to fixed pixels
// at bundle time and no setting can scale them.
module.exports = withNativeWind(config, {
  input: "./global.css",
  inlineRem: false,
});
