const {
  withAndroidManifest,
  withAppBuildGradle,
  withStringsXml,
} = require("expo/config-plugins");

/**
 * Config plugin that wires the development variant into the Android project:
 *
 *  - applicationIdSuffix ".dev"  when APP_VARIANT=development, so dev installs as
 *    com.dashboarr.app.dev and coexists side-by-side with the prod build.
 *  - resValue app_name "Dashboarr Dev" / "Dashboarr" so the launcher icon labels
 *    are visually distinguishable. The matching app_name entry in
 *    strings.xml is removed to avoid a duplicate-resource error.
 *  - URL scheme "dashboarr-dev" / "dashboarr" through the appScheme manifest
 *    placeholder. Prebuild writes whichever scheme APP_VARIANT had at the time,
 *    so without this a prod prebuild built as dev got the ".dev" id but kept
 *    dashboarr://, and the dev launcher URL, deep links and widget taps
 *    (all dashboarr-dev://) had no handler.
 *  - Skips the com.google.gms.google-services plugin in dev, since
 *    google-services.json only has a client for the prod package and FCM in dev
 *    isn't worth a second Firebase registration. Push is no-op in dev;
 *    lib/expo-push.ts already swallows the failure.
 *
 * The Gradle env-var conditional means the SAME prebuilt android/ project can
 * produce both variants by toggling APP_VARIANT at gradlew invocation time —
 * no second prebuild needed when switching.
 */

const APP_SCHEMES = new Set(["dashboarr", "dashboarr-dev"]);
const SCHEME_PLACEHOLDER = "${appScheme}";

const VARIANT_BLOCK = `        if (System.getenv("APP_VARIANT") == "development") {
            applicationIdSuffix ".dev"
            resValue "string", "app_name", "Dashboarr Dev"
            manifestPlaceholders.appScheme = "dashboarr-dev"
        } else {
            resValue "string", "app_name", "Dashboarr"
            manifestPlaceholders.appScheme = "dashboarr"
        }
`;

// The block as any version of this plugin wrote it. `prebuild --no-clean`
// keeps an existing android/, whose block can predate lines added since (the
// appScheme placeholder the manifest now needs), so it is replaced, not kept.
const EXISTING_VARIANT_BLOCK =
  /^[ \t]*if \(System\.getenv\("APP_VARIANT"\) == "development"\) \{\n[ \t]*applicationIdSuffix "\.dev"\n[\s\S]*?\} else \{\n[\s\S]*?\n[ \t]*\}\n/m;

function injectVariantBlock(buildGradle) {
  if (EXISTING_VARIANT_BLOCK.test(buildGradle)) {
    buildGradle = buildGradle.replace(EXISTING_VARIANT_BLOCK, VARIANT_BLOCK);
  } else {
    // Append the variant switch at the end of defaultConfig (anchored on the
    // closing brace of the buildConfigField line we know is present).
    buildGradle = buildGradle.replace(
      /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL"[^\n]*\n)/,
      `$1\n${VARIANT_BLOCK}`
    );
  }

  // Wrap the google-services plugin application so dev builds don't fail when
  // there's no matching client entry for com.dashboarr.app.dev. Already
  // wrapped, the line is indented and doesn't match again.
  buildGradle = buildGradle.replace(
    /^apply plugin: 'com\.google\.gms\.google-services'\s*$/m,
    `if (System.getenv("APP_VARIANT") != "development") {\n    apply plugin: 'com.google.gms.google-services'\n}`
  );

  return buildGradle;
}

// Runs after Expo's scheme mod (later-registered mods run first, and Expo's
// built-in plugins register after the app's), so the scheme is already there.
// On `prebuild --no-clean` Expo doesn't recognize the placeholder and appends
// the literal scheme again, so only the first placeholder entry is kept.
function useSchemePlaceholder(manifest) {
  for (const activity of manifest.manifest.application?.[0]?.activity ?? []) {
    for (const filter of activity["intent-filter"] ?? []) {
      if (!filter.data) continue;
      let kept = false;
      filter.data = filter.data.filter((data) => {
        const scheme = data.$?.["android:scheme"];
        if (scheme !== SCHEME_PLACEHOLDER && !APP_SCHEMES.has(scheme)) {
          return true;
        }
        data.$["android:scheme"] = SCHEME_PLACEHOLDER;
        if (kept) return false;
        kept = true;
        return true;
      });
    }
  }
  return manifest;
}

function withDevVariant(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = injectVariantBlock(cfg.modResults.contents);
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = useSchemePlaceholder(cfg.modResults);
    return cfg;
  });

  config = withStringsXml(config, (cfg) => {
    const strings = cfg.modResults?.resources?.string ?? [];
    cfg.modResults.resources.string = strings.filter(
      (entry) => entry?.$?.name !== "app_name"
    );
    return cfg;
  });

  return config;
}

module.exports = withDevVariant;
