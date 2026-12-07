const { withGradleProperties } = require("expo/config-plugins");

// Expo SDK 58's Android template turns R8 on for release builds. Release-only
// shrinking can strip classes that native modules or our own modules reach by
// reflection, and that only shows up as a crash in a store build. Keep release
// builds unminified, as they were before SDK 58, until R8 gets its own
// release-build test pass.
function withReleaseMinifyOff(config) {
  return withGradleProperties(config, (config) => {
    const key = "android.enableMinifyInReleaseBuilds";
    const prop = config.modResults.find(
      (item) => item.type === "property" && item.key === key
    );
    if (prop) {
      prop.value = "false";
    } else {
      config.modResults.push({ type: "property", key, value: "false" });
    }
    return config;
  });
}

module.exports = withReleaseMinifyOff;
