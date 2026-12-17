// Mirror metro.config.js: the app keeps React Native's fetch (see the comment
// there). Set here so every Jest worker inherits it before expo's runtime
// decides which fetch to install.
process.env.EXPO_PUBLIC_USE_RN_FETCH ??= "1";

/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/**/*.test.ts", "<rootDir>/**/*.test.tsx"],
  transformIgnorePatterns: [
    "node_modules/(?!(jest-)?react-native|@react-native|@react-navigation|expo(nent)?|@expo(nent)?/.*|@unimodules/.*|unimodules|sentry-expo|native-base|standard-navigation|@noble/.*)",
  ],
  setupFiles: ["<rootDir>/jest.setup.js"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
  testPathIgnorePatterns: [
    "/node_modules/",
    "/android/",
    "/ios/",
    "/.expo/",
    "/backend/",
  ],
  collectCoverageFrom: [
    "store/config-migrations.ts",
    "store/config-schema.ts",
    "lib/url-validation.ts",
    "lib/config-crypto.ts",
    "lib/utils.ts",
    "lib/wake-on-lan.ts",
    "lib/device-auth.ts",
    "services/backend-backup.ts",
  ],
  testTimeout: 15_000,
};
