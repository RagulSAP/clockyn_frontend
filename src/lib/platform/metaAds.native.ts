import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { setAnalyticsProvider } from './analytics';
import { toMetaCalls, type MetaIdentity } from './metaAdsCore';

let started: Promise<boolean> | null = null;

/**
 * Starts Meta install / event measurement, once per app run. A no-op unless the build has the Meta app id and client token
 * (`app.config.ts`), and in Expo Go, where the native module does not exist. Resolves true when the SDK is running.
 *
 * iPhone: tracking is switched off and the app never shows the tracking prompt, so Meta counts installs without the device's
 * advertising id (Apple's aggregated ad measurement). Android uses its advertising id, which has no prompt.
 */
export function initMetaAds(): Promise<boolean> {
  if (Constants.expoConfig?.extra?.metaAdsConfigured !== true) return Promise.resolve(false);
  started ??= (async () => {
    try {
      const { AppEventsLogger, Settings } = await import('react-native-fbsdk-next');
      if (Platform.OS === 'ios') await Settings.setAdvertiserTrackingEnabled(false);
      Settings.initializeSDK();
      setAnalyticsProvider({
        logEvent(name, params) {
          for (const call of toMetaCalls(name, params)) {
            if (call.params) AppEventsLogger.logEvent(call.name, call.params);
            else AppEventsLogger.logEvent(call.name);
          }
        },
      });
      return true;
    } catch {
      return false; // no native module in this build: the app runs without Meta measurement
    }
  })();
  return started;
}

/** Meta's anonymous id for this install plus device details, for the server-side Purchase. Null when Meta is not running. */
export async function getMetaIdentity(): Promise<MetaIdentity | null> {
  if (!(await initMetaAds())) return null;
  try {
    const { AppEventsLogger } = await import('react-native-fbsdk-next');
    const anonId = await AppEventsLogger.getAnonymousID();
    if (!anonId) return null;
    return {
      anonId,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: Constants.expoConfig?.version ?? '',
      osVersion: String(Platform.Version),
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      trackingEnabled: Platform.OS !== 'ios',
    };
  } catch {
    return null;
  }
}
