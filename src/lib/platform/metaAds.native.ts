import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Dimensions, PixelRatio, Platform } from 'react-native';

import { setAnalyticsProvider } from './analytics';
import { toMetaCalls, type MetaIdentity } from './metaAdsCore';

let started: Promise<boolean> | null = null;

/**
 * Returns the current iOS ATT permission status without showing a prompt.
 * On Android always returns 'granted'. Falls back to 'undetermined' if expo-tracking-transparency
 * is not installed (run `npx expo install expo-tracking-transparency` to add it).
 */
async function _getAttStatus(): Promise<'granted' | 'denied' | 'undetermined' | 'restricted'> {
  if (Platform.OS !== 'ios') return 'granted';
  try {
    // install with: npx expo install expo-tracking-transparency
    // @ts-ignore
    const att = await import('expo-tracking-transparency');
    const { status } = await (att as any).getTrackingPermissionsAsync();
    return status as 'granted' | 'denied' | 'undetermined' | 'restricted';
  } catch { return 'undetermined'; }
}

/**
 * Shows the iOS ATT system prompt if status is undetermined; otherwise returns the stored decision.
 * On Android always returns true. Never throws.
 */
async function _requestAtt(): Promise<boolean> {
  if (Platform.OS !== 'ios') return true;
  try {
    // @ts-ignore
    const att = await import('expo-tracking-transparency');
    const { status } = await (att as any).requestTrackingPermissionsAsync();
    return status === 'granted';
  } catch { return false; }
}

/**
 * Starts Meta install / event measurement, once per app run. A no-op unless the build has the Meta app id and client token
 * (`app.config.ts`), and in Expo Go, where the native module does not exist. Resolves true when the SDK is running.
 *
 * iOS: sets advertiserTrackingEnabled from the current ATT status (not hardcoded false). If ATT is undetermined, it defaults
 * to false for now; getDeviceIdentity (called after login) shows the prompt and updates it. Android: always enabled.
 */
export function initMetaAds(): Promise<boolean> {
  if (Constants.expoConfig?.extra?.metaAdsConfigured !== true) return Promise.resolve(false);
  started ??= (async () => {
    try {
      const { AppEventsLogger, Settings } = await import('react-native-fbsdk-next');
      if (Platform.OS === 'ios') {
        // Use the stored ATT decision. If undetermined (first launch before the prompt), default to false.
        // getDeviceIdentity shows the prompt after login and calls setAdvertiserTrackingEnabled again.
        const attGranted = (await _getAttStatus()) === 'granted';
        await Settings.setAdvertiserTrackingEnabled(attGranted);
      }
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

// ─── Device identity (independent of Meta SDK) ───────────────────────────────────────────────────
// Used by useMetaAds to populate meta_identity on the server so CAPI milestone events have real
// extinfo. Works even when the Meta SDK is not configured in the build.

const _ANON_KEY = 'clockyn_meta_anon_v1';

function _makeUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

async function _getOrCreateAnonId(): Promise<string> {
  // Prefer the FBSDK anon id: it matches what AppEventsLogger sends and helps Meta deduplicate.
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

async function _storageSizeGb(): Promise<{ total?: string; free?: string }> {
  try {
    const [free, total] = await Promise.all([
      FileSystem.getFreeDiskStorageAsync(),
      FileSystem.getTotalDiskCapacityAsync(),
    ]);
    return {
      total: total ? String(Math.round(total / 1_073_741_824)) : undefined,
      free:  free  ? String(Math.round(free  / 1_073_741_824)) : undefined,
    };
  } catch { return {}; }
}

/**
 * Device identity for the server-side CAPI payload. Works without the Meta SDK: falls back to a
 * stable UUID stored in the keychain when FBSDK is not configured. Never returns null on a real
 * device (always has at minimum anonId, platform, appVersion, osVersion, locale, timezone).
 *
 * On iOS: requests ATT permission if still undetermined (shows the system prompt once, after login).
 * Sets advertiserTrackingEnabled on the FBSDK to match the user's decision. iOS IDFA (madid) is not
 * collected here — that requires react-native-advertising-id; for now madid is Android-only.
 */
export async function getDeviceIdentity(): Promise<MetaIdentity | null> {
  try {
    // On iOS, request ATT now (after login = after showing value). On repeat calls the stored
    // decision is returned immediately with no prompt. On Android this is a no-op returning true.
    const trackingEnabled = await _requestAtt();

    // If the FBSDK is running, sync its tracking state to the user's fresh ATT decision.
    if (Platform.OS === 'ios' && started) {
      try {
        const { Settings } = await import('react-native-fbsdk-next');
        await Settings.setAdvertiserTrackingEnabled(trackingEnabled);
      } catch {}
    }

    const [anonId, storage] = await Promise.all([_getOrCreateAnonId(), _storageSizeGb()]);
    const { width, height } = Dimensions.get('screen');
    // Platform.constants.Model is an Android-only field; iOS model requires expo-device (not installed).
    const deviceModel: string | undefined =
      Platform.OS === 'android'
        ? (String((Platform.constants as Record<string, unknown>)?.Model ?? '') || undefined)
        : undefined;
    return {
      anonId,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: Constants.expoConfig?.version ?? '',
      osVersion: String(Platform.Version),
      deviceModel,
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timezoneAbbr: _timezoneAbbr(),
      trackingEnabled,
      screenWidth:   String(Math.round(width)),
      screenHeight:  String(Math.round(height)),
      screenDensity: String(PixelRatio.get()),
      storageTotalGb: storage.total,
      storageFreeGb:  storage.free,
    };
  } catch { return null; }
}
