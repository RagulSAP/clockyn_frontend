/**
 * Expo config plugin — platform-aware wrapper around `@react-native-firebase/app`'s config plugin.
 *
 * The stock RNFB plugin applies its iOS *and* Android halves unconditionally, and each half throws when its
 * Firebase file (`expo.ios.googleServicesFile` / `expo.android.googleServicesFile`) is not configured. That
 * breaks e.g. `eas build -p android` when only GOOGLE_SERVICES_JSON is provided. `app.config.ts` tells this wrapper
 * which files exist and only the matching halves are applied. iOS additionally gets `FirebaseApp.configure()`
 * (see ./withIosFirebaseConfigure.js).
 *
 * Props: `{ android: boolean, ios: boolean }`.
 */
const path = require('node:path');
const { withPlugins, withPodfile } = require('expo/config-plugins');

// The package `exports` map does not expose the plugin's internals, so load them by file path.
const rnfbRoot = path.dirname(require.resolve('@react-native-firebase/app/package.json'));
const rnfbIos = require(path.join(rnfbRoot, 'plugin', 'build', 'ios'));
const rnfbAndroid = require(path.join(rnfbRoot, 'plugin', 'build', 'android'));
const withIosFirebaseConfigure = require('./withIosFirebaseConfigure');

const GOOGLE_UTILITIES_POD = "pod 'GoogleUtilities', :modular_headers => true";

const withGoogleUtilitiesModularHeaders = (config) =>
  withPodfile(config, (cfg) => {
    const contents = cfg.modResults.contents;
    if (contents.includes(GOOGLE_UTILITIES_POD)) return cfg;

    const target = /^([ \t]*)target\s+(['"])[^'"\r\n]+\2\s+do\s*(?:#.*)?$/m.exec(contents);
    if (!target) {
      throw new Error('withFirebase: could not find an iOS app target in the Podfile to enable GoogleUtilities modular headers.');
    }

    const insertAt = target.index + target[0].length;
    cfg.modResults.contents =
      contents.slice(0, insertAt) + `\n${target[1]}  ${GOOGLE_UTILITIES_POD}` + contents.slice(insertAt);
    return cfg;
  });

/** @type {import('expo/config-plugins').ConfigPlugin<{ android?: boolean; ios?: boolean }>} */
const withFirebase = (config, props = {}) => {
  const plugins = [];
  // RNFirebase's default SPM integration is incompatible with static CocoaPods linkage.
  // Apply this even without a plist: autolinking still includes RNFirebase in that case.
  plugins.push([rnfbIos.withIosDisableSPM, { ios: { disableSPM: true } }]);
  // FirebaseCoreInternal imports GoogleUtilities from Swift with static CocoaPods linkage.
  plugins.push(withGoogleUtilitiesModularHeaders);
  if (props.ios) {
    plugins.push(rnfbIos.withFirebaseAppDelegate, rnfbIos.withIosGoogleServicesFile, withIosFirebaseConfigure);
  }
  if (props.android) {
    plugins.push(
      rnfbAndroid.withBuildscriptDependency,
      rnfbAndroid.withApplyGoogleServicesPlugin,
      rnfbAndroid.withCopyAndroidGoogleServices,
    );
  }
  return withPlugins(config, plugins);
};

module.exports = withFirebase;
