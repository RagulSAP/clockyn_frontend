/**
 * SecureStore wrappers for bearer tokens that must not live in unencrypted AsyncStorage.
 * Uses iOS Keychain / Android Keystore (hardware-backed on modern devices).
 * All helpers are fire-and-forget-safe: errors never crash the app — the worst outcome is a session that must re-authenticate.
 * A failure is written to the device log (a silent failure here once signed every phone user out each time the app was closed).
 *
 * KEY NAMES: expo-secure-store accepts ONLY letters, digits, ".", "-" and "_" and throws "Invalid key provided to SecureStore" for
 * anything else (no "@", no "/"). The keys used to be "@clockyn/secure-access-token": every save failed, the token only lived in memory,
 * and after the app was closed the first request had no token and was answered 401 ("Your session expired").
 */
import * as SecureStore from 'expo-secure-store';

export const SECURE_KEYS = {
  accessToken: 'clockyn.secure-access-token',
  deviceToken: 'clockyn.secure-device-token',
} as const;
const KEY_ACCESS_TOKEN = SECURE_KEYS.accessToken;
const KEY_DEVICE_TOKEN = SECURE_KEYS.deviceToken;

function logFailure(action: string, error: unknown): void {
  console.warn(`[secure-token] ${action} failed:`, error instanceof Error ? error.message : error);
}

export async function saveSecureAccessToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, token);
  } catch (e) {
    logFailure('saving the access token', e);
  }
}

export async function readSecureAccessToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY_ACCESS_TOKEN);
  } catch (e) {
    logFailure('reading the access token', e);
    return null;
  }
}

export async function clearSecureAccessToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY_ACCESS_TOKEN);
  } catch {}
}

export async function saveSecureDeviceToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY_DEVICE_TOKEN, token);
  } catch (e) {
    logFailure('saving the device token', e);
  }
}

export async function readSecureDeviceToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY_DEVICE_TOKEN);
  } catch (e) {
    logFailure('reading the device token', e);
    return null;
  }
}

export async function clearSecureDeviceToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY_DEVICE_TOKEN);
  } catch {}
}

export async function clearAllSecureTokens(): Promise<void> {
  await Promise.all([clearSecureAccessToken(), clearSecureDeviceToken()]);
}
