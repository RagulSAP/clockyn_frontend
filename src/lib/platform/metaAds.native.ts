import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as FileSystem from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Tracking from 'expo-tracking-transparency';
import { Dimensions, PixelRatio, Platform } from 'react-native';

import { setAnalyticsProvider } from './analytics';
import { cleanAdvertisingId, toMetaCalls, type MetaIdentity } from './metaAdsCore';

let started: Promise<boolean> | null = null;

/** The current iOS App Tracking Transparency answer, without showing the prompt. Android has no prompt: 'granted'. */
async function _getAttStatus(): Promise<'granted' | 'denied' | 'undetermined' | 'restricted'> {
  if (Platform.OS !== 'ios') return 'granted';
  try {
    const { status } = await Tracking.getTrackingPermissionsAsync();
    return status as 'granted' | 'denied' | 'undetermined' | 'restricted';
  } catch { return 'undetermined'; }
}

/**
 * iOS: shows the ATT system prompt when the answer is still undetermined (the OS shows it once only; later calls return the stored
 * answer with no prompt), and returns whether tracking is allowed. Android: no prompt, true. Never throws.
 */
async function _requestAtt(): Promise<boolean> {
  if (Platform.OS !== 'ios') return true;
  try {
    const { status } = await Tracking.requestTrackingPermissionsAsync();
    return status === 'granted';
  } catch { return false; }
}

/**
 * Starts Meta install / event measurement, once per app run. A no-op unless the build has the Meta app id and client token
 * (`app.config.ts`), and in Expo Go, where the native module does not exist. Resolves true when the SDK is running.
 *
 * iOS: advertiser tracking follows the stored ATT answer (not a hard-coded false). While it is undetermined it is off; getDeviceIdentity
 * (called after login) shows the prompt and updates it. Android: no prompt.
 */
export function initMetaAds(): Promise<boolean> {
  if (Constants.expoConfig?.extra?.metaAdsConfigured !== true) return Promise.resolve(false);
  started ??= (async () => {
    try {
      const { AppEventsLogger, Settings } = await import('react-native-fbsdk-next');
      if (Platform.OS === 'ios') await Settings.setAdvertiserTrackingEnabled((await _getAttStatus()) === 'granted');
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

// ─── Device identity (independent of the Meta SDK) ───────────────────────────────────────────────
// Used by useMetaAds to fill meta_identity on the server so the Conversions API milestone events have real extinfo.

const _ANON_KEY = 'clockyn_meta_anon_v1';

function _makeUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

async function _getOrCreateAnonId(): Promise<string> {
  // Prefer the FBSDK anon id: it matches what AppEventsLogger sends.
  if (await initMetaAds()) {
    try {
      const { AppEventsLogger } = await import('react-native-fbsdk-next');
      const id = await AppEventsLogger.getAnonymousID();
      if (id) return id;
    } catch {}
  }
  // Fallback: a stable UUID for this install, persisted in the keychain.
  let id = await SecureStore.getItemAsync(_ANON_KEY);
  if (!id) {
    id = _makeUuid();
    await SecureStore.setItemAsync(_ANON_KEY, id);
  }
  return id;
}

function _timezoneAbbr(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date());
    return parts.find(p => p.type === 'timeZoneName')?.value ?? '';
  } catch { return ''; }
}

/**
 * Android only. On iOS the disk-space APIs are on Apple's "required reason" list and none of the allowed reasons covers sending the
 * value to an ad network, so iOS reports no storage (extinfo positions 13 and 14 stay empty).
 */
async function _storageSizeGb(): Promise<{ total?: string; free?: string }> {
  if (Platform.OS !== 'android') return {};
  try {
    const [free, total] = await Promise.all([FileSystem.getFreeDiskStorageAsync(), FileSystem.getTotalDiskCapacityAsync()]);
    return {
      total: total ? String(Math.round(total / 1_073_741_824)) : undefined,
      free:  free  ? String(Math.round(free  / 1_073_741_824)) : undefined,
    };
  } catch { return {}; }
}

/**
 * Whether ad tracking is allowed, and the advertising id when it is.
 *  iOS:     the ATT answer (prompt shown here when still undetermined); the IDFA only after "granted", never when denied.
 *  Android: the advertising id (GAID); it is null when the user turned ad personalisation off, and then tracking counts as not allowed.
 * The id is read fresh each time and never stored on the phone.
 */
async function _trackingConsent(): Promise<{ allowed: boolean; madid?: string }> {
  if (Platform.OS === 'ios' && !(await _requestAtt())) return { allowed: false };
  let madid: string | undefined;
  try { madid = cleanAdvertisingId(await Tracking.getAdvertisingIdAsync()); } catch {}
  return { allowed: Platform.OS === 'ios' ? true : Boolean(madid), madid };
}

/**
 * Device identity for the server-side CAPI payload. Works without the Meta SDK: falls back to a stable UUID in the keychain when the
 * FBSDK is not configured. Always has at minimum anonId, platform, versions, locale and timezone on a real device.
 *
 * Collected: platform, app/OS version, device model (expo-device), locale, timezone (+ abbreviation), screen size and density, Android
 * storage, the tracking answer and, when allowed, the advertising id. Not collected: carrier and CPU cores (no reliable API in the
 * managed Expo workflow: carrier info is deprecated on iOS 16+, and Hermes has no core-count API), names, emails, phone numbers.
 */
export async function getDeviceIdentity(): Promise<MetaIdentity | null> {
  try {
    const { allowed, madid } = await _trackingConsent();

    // Keep the FBSDK in step with the user's answer.
    if (Platform.OS === 'ios' && started) {
      try {
        const { Settings } = await import('react-native-fbsdk-next');
        await Settings.setAdvertiserTrackingEnabled(allowed);
      } catch {}
    }

    const [anonId, storage] = await Promise.all([_getOrCreateAnonId(), _storageSizeGb()]);
    const { width, height } = Dimensions.get('screen');
    return {
      anonId,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: Constants.expoConfig?.version ?? '',
      osVersion: Device.osVersion ?? String(Platform.Version),
      deviceModel: Device.modelName ?? undefined,
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timezoneAbbr: _timezoneAbbr(),
      trackingEnabled: allowed,
      madid: allowed ? madid : undefined,
      screenWidth: String(Math.round(width)),
      screenHeight: String(Math.round(height)),
      screenDensity: String(PixelRatio.get()),
      storageTotalGb: storage.total,
      storageFreeGb: storage.free,
    };
  } catch { return null; }
}
