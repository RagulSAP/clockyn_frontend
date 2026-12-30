import type { ExpoConfig, ConfigContext } from 'expo/config';
import fs from 'node:fs';

/**
 * Clockyn — Expo app configuration.
 *
 * Everything environment-specific (store ids, API keys, push credentials) comes from env vars so no
 * credentials live in the repository. See `.env.example`.
 */
const APP_ID = process.env.APP_ID ?? 'com.clockyn.app';
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID || 'dcae5d96-b513-4274-94b7-79167b05283a';
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY ?? '';
const GOOGLE_SERVICES_JSON = process.env.GOOGLE_SERVICES_JSON ?? './google-services.json';
const GOOGLE_SERVICE_INFO_PLIST = process.env.GOOGLE_SERVICE_INFO_PLIST ?? './GoogleService-Info.plist';
// Optional: the 10-character Apple Team ID. `@bacons/apple-targets` (iPhone notification extension) uses it for the extension's
// signing; EAS Build sets signing itself, so it is only needed to silence the plugin's warning or to build in Xcode.
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID?.trim() || undefined;

// Meta (Facebook / Instagram) app-install and app-event measurement. Both values come from the Meta developer dashboard (Settings > Basic;
// the client token is under Advanced). Without them the SDK is not built in at all and the app behaves as before.
const META_APP_ID = process.env.META_APP_ID?.trim() ?? '';
const META_CLIENT_TOKEN = process.env.META_CLIENT_TOKEN?.trim() ?? '';
const metaAdsConfigured = Boolean(META_APP_ID && META_CLIENT_TOKEN);

// A build without the Meta values ships WITHOUT the Meta SDK: no installs or app events reach Meta, and nothing in the app says so.
// So on EAS Build: a half-set pair always fails; a missing pair fails the `production` profile and warns loudly on the others.
// Intentional escape hatch for a production build that must not have the SDK: set ALLOW_BUILD_WITHOUT_META=1 for that build.
// Names only are printed here, never the values. Required EAS env vars: see META_ADS_SETUP.md, section 4.
if (process.env.EAS_BUILD === 'true') {
  const profile = process.env.EAS_BUILD_PROFILE ?? 'unknown';
  const missing = [!META_APP_ID && 'META_APP_ID', !META_CLIENT_TOKEN && 'META_CLIENT_TOKEN'].filter(Boolean) as string[];
  const half = missing.length === 1;
  const blocked = process.env.ALLOW_BUILD_WITHOUT_META !== '1' && (half || (missing.length === 2 && profile === 'production'));
  const message = `EAS build profile "${profile}" has no ${missing.join(' and ')}. The app would ship WITHOUT the Meta SDK (no install or app-event tracking for Meta ads). ` +
    'Add the variable(s) to this profile\'s EAS environment (`eas env:create --name META_APP_ID --environment ' + (profile === 'unknown' ? 'production' : profile) + ' --visibility plaintext`; ' +
    'META_CLIENT_TOKEN the same way), or set ALLOW_BUILD_WITHOUT_META=1 if this build must not include the SDK.';
  if (missing.length && blocked) throw new Error(message);
  if (missing.length && missing.length === 2) console.warn(`[meta] WARNING: ${message}`);
}

// The app has no default backend address (src/config/env.ts). On EAS build servers (EAS_BUILD=true) a build without one would ship an app that
// cannot reach any backend, so stop it here with a clear message. Create the variable for the profile's environment:
//   eas env:create --name EXPO_PUBLIC_API_BASE_URL --value https://your-backend-address --environment preview --visibility plaintext
if (process.env.EAS_BUILD === 'true' && !(process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim()) {
  throw new Error('EXPO_PUBLIC_API_BASE_URL is not set for this EAS environment. Add it with `eas env:create` (see the Expo build tab of clockyn_run_commands.html), then build again.');
}

// Native push (FCM) needs per-environment Firebase files. Only wire the Firebase config plugin when
// they exist so the app still prebuilds/runs (without push) in environments that don't have them.
const hasAndroidFirebase = fs.existsSync(GOOGLE_SERVICES_JSON);
const hasIosFirebase = fs.existsSync(GOOGLE_SERVICE_INFO_PLIST);

// `isAutoInitEnabled: false`: the SDK collects nothing until `initMetaAds()` (src/lib/platform/metaAds.native.ts) starts it.
// `iosUserTrackingPermission` adds NSUserTrackingUsageDescription to Info.plist, which Apple requires for any app that links
// the Facebook SDK (the SDK reads ATT status at init time). The ATT prompt is shown after first login — not on cold launch —
// via src/lib/platform/metaAds.native.ts:getDeviceIdentity. `autoLogAppEventsEnabled` reports installs and app opens (what
// app-promotion campaigns are measured on). `advertiserIDCollectionEnabled: true` lets the SDK use the IDFA when ATT is granted.
const metaAdsPlugins: NonNullable<ExpoConfig['plugins']> = metaAdsConfigured
  ? [
      [
        'react-native-fbsdk-next',
        {
          appID: META_APP_ID,
          clientToken: META_CLIENT_TOKEN,
          displayName: 'Clockyn',
          isAutoInitEnabled: false,
          autoLogAppEventsEnabled: true,
          advertiserIDCollectionEnabled: true,
          // Required by Apple: present in Info.plist whenever the FBSDK is linked. Shown in the iOS ATT system dialog.
          iosUserTrackingPermission: 'Allow Clockyn to use your advertising identifier to show you relevant ads on Facebook and Instagram.',
        },
      ],
    ]
  : [];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Clockyn',
  slug: 'clockyn',
  scheme: 'clockyn',
  version: '1.0.8',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#0A0A0A',
  ios: {
    supportsTablet: true,
    bundleIdentifier: APP_ID,
    ...(APPLE_TEAM_ID ? { appleTeamId: APPLE_TEAM_ID } : {}),
    ...(hasIosFirebase ? { googleServicesFile: GOOGLE_SERVICE_INFO_PLIST } : {}),
    // Apple privacy manifest (PrivacyInfo.xcprivacy): the Facebook SDK pod ships its own; this adds what the APP itself does with the
    // advertising id (read after ATT consent, sent to Meta and to our server). Only when the build has Meta. The tracking domains are
    // declared by the Facebook SDK's own manifest.
    ...(metaAdsConfigured
      ? {
          privacyManifests: {
            // Apple ITMS-91064: NSPrivacyTracking MUST be true whenever any NSPrivacyTrackingDomains entry
            // exists. We do track (Meta SDK + ATT), so it is true. The Facebook SDK manifests declare
            // ep1.facebook.com; it is repeated here so this app-level manifest agrees with them.
            NSPrivacyTracking: true,
            NSPrivacyTrackingDomains: ['ep1.facebook.com'],
            NSPrivacyCollectedDataTypes: [
              {
                NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeDeviceID',
                NSPrivacyCollectedDataTypeLinked: true,
                NSPrivacyCollectedDataTypeTracking: true,
                NSPrivacyCollectedDataTypePurposes: [
                  'NSPrivacyCollectedDataTypePurposeThirdPartyAdvertising',
                  'NSPrivacyCollectedDataTypePurposeDeveloperAdvertising',
                  'NSPrivacyCollectedDataTypePurposeAnalytics',
                ],
              },
            ],
          },
        }
      : {}),
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      // No `location` (background tracking is Android-only) and no `fetch` (no background-fetch task is used).
      // `remote-notification` lets FCM data messages wake the app. Usage-description strings live in the
      // plugin options below (camera / photos / location) because the plugins write those keys.
      UIBackgroundModes: ['remote-notification'],
    },
  },
  android: {
    package: APP_ID,
    // Session data lives in AsyncStorage: keep it out of Auto Backup / device-to-device transfers.
    allowBackup: false,
    // Expo adds SYSTEM_ALERT_WINDOW by default; release builds do not need it (the debug manifest keeps it for the dev menu).
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
    adaptiveIcon: {
      backgroundColor: '#0A0A0A',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    ...(hasAndroidFirebase ? { googleServicesFile: GOOGLE_SERVICES_JSON } : {}),
    permissions: [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_LOCATION',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.VIBRATE',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.CAMERA',
      // Lets the Meta SDK read the Android advertising id (Android 13+ returns zeros without it). Only declared when the build has Meta.
      ...(metaAdsConfigured ? ['com.google.android.gms.permission.AD_ID'] : []),
      // No READ_MEDIA_IMAGES: photos are picked with the system photo picker, which needs no permission (expo-image-picker asks for none on
      // Android 13+, and uses READ_EXTERNAL_STORAGE up to Android 12 that the library declares itself). Declaring it would also trigger
      // Google Play's photo and video permissions declaration form.
    ],
    config: GOOGLE_MAPS_API_KEY ? { googleMaps: { apiKey: GOOGLE_MAPS_API_KEY } } : undefined,
  },
  web: {
    bundler: 'metro',
    output: 'single',
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-image',
    'expo-sharing',
    'expo-tracking-transparency',
    '@react-native-community/datetimepicker',
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 200, resizeMode: 'contain', backgroundColor: '#F2F1EE', dark: { image: './assets/splash-icon-dark.png', backgroundColor: '#0A0A0A' } }],
    // The app only captures stills (never audio/video), so the microphone permission is not requested.
    ['expo-camera', { cameraPermission: 'Allow Clockyn to use your camera for face verification, profile photos and photos shared in chat.', microphonePermission: false, recordAudioAndroid: false }],
    ['expo-image-picker', { photosPermission: 'Allow Clockyn to access your photos for profile pictures, receipts and sharing in chat.', cameraPermission: 'Allow Clockyn to use your camera for face verification, profile photos and photos shared in chat.', microphonePermission: false }],
    [
      'expo-location',
      {
        locationWhenInUsePermission: 'Allow Clockyn to use your location while the app is open to verify attendance and log field-staff visit locations.',
        // iOS never tracks in the background (Android-only policy): do not ship the "Always" / motion / full-accuracy strings.
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        motionUsagePermission: false,
        locationFullAccuracyPermission: false,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        androidForegroundServiceIcon: './assets/notification-icon.png',
      },
    ],
    // `defaultChannel` = FCM default channel: pushes shown by the OS while the app is closed use the MAX-importance channel created at runtime.
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#06C270', defaultChannel: 'attendance_notifications' }],
    // Platform-aware wrapper around the `@react-native-firebase/app` plugin: applies each half only when its file exists
    // (the stock plugin throws for the platform without a file), disables SPM for static CocoaPods linkage, and adds
    // iOS `FirebaseApp.configure()` (the stock plugin cannot find its AppDelegate anchor in the SDK 58 template).
    // See plugins/withFirebase.js.
    ['./plugins/withFirebase', { android: hasAndroidFirebase, ios: hasIosFirebase }],
    // expo-task-manager's plugin force-adds the iOS `fetch` background mode; the app does not use it.
    './plugins/withIosBackgroundModes',
    // iPhone Notification Service Extension (targets/notification-service): downloads the picture of a push so a long-press
    // shows the preview. EAS registers its app id `<bundle id>.notification-service` on the first iOS build.
    '@bacons/apple-targets',
    ...metaAdsPlugins,
  ],
  experiments: { typedRoutes: true },
  extra: {
    router: {},
    // `android.config` (where the key lives) is stripped from the runtime manifest; the map component needs to know
    // whether a key was baked into this build (Android without one would crash natively when a map view is created).
    googleMapsKeyConfigured: Boolean(GOOGLE_MAPS_API_KEY),
    // The runtime check for `initMetaAds()`: builds without the Meta values must not start the SDK.
    metaAdsConfigured,
    eas: { projectId: EAS_PROJECT_ID },
  },
});
