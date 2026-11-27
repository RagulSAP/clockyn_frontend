/**
 * SecureStore wrappers for bearer tokens that must not live in unencrypted AsyncStorage.
 * Uses iOS Keychain / Android Keystore (hardware-backed on modern devices).
 * All helpers are fire-and-forget-safe: errors are swallowed so a SecureStore failure
 * never crashes the app — the worst outcome is a session that must re-authenticate.
 */
import * as SecureStore from 'expo-secure-store';

const KEY_ACCESS_TOKEN = '@clockyn/secure-access-token';
const KEY_DEVICE_TOKEN = '@clockyn/secure-device-token';

export async function saveSecureAccessToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, token);
  } catch {}
}

export async function readSecureAccessToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY_ACCESS_TOKEN);
  } catch {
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
  } catch {}
}

export async function readSecureDeviceToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY_DEVICE_TOKEN);
  } catch {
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
