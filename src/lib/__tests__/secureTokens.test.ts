/**
 * The login token must survive closing the app. expo-secure-store throws "Invalid key provided to SecureStore" for any key that has
 * a character other than letters, digits, ".", "-" and "_". The old keys ("@clockyn/secure-access-token") failed on every phone, the error
 * was swallowed, the token was never saved and the next app start was answered 401 ("Your session expired"). These tests run the REAL
 * library's key check (it runs in JavaScript before the native call) so a bad key name can never come back.
 */
import * as SecureStore from 'expo-secure-store';

import { SECURE_KEYS, readSecureAccessToken, saveSecureAccessToken } from '../secureTokens';

const invalidKeyError = async (key: string): Promise<string | null> => {
  try {
    await SecureStore.setItemAsync(key, 'value');
    return null;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return /Invalid key/i.test(message) ? message : null;       // any other failure (no native module in jest) is not a key problem
  }
};

describe('secure token keys', () => {
  it('the old key names are rejected by the library (proves this test can see the bug)', async () => {
    expect(await invalidKeyError('@clockyn/secure-access-token')).toMatch(/Invalid key/);
    expect(await invalidKeyError('@clockyn/secure-device-token')).toMatch(/Invalid key/);
  });

  it.each(Object.entries(SECURE_KEYS))('%s key is accepted by the library', async (_name, key) => {
    expect(key).toMatch(/^[\w.-]+$/);
    expect(await invalidKeyError(key)).toBeNull();
  });
});

describe('secure token helpers', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => warn.mockRestore());

  it('a failing save or read is logged (not hidden) and never throws', async () => {
    jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(new Error('keychain unavailable'));
    jest.spyOn(SecureStore, 'getItemAsync').mockRejectedValueOnce(new Error('keychain unavailable'));
    await expect(saveSecureAccessToken('tok')).resolves.toBeUndefined();
    await expect(readSecureAccessToken()).resolves.toBeNull();
    const logged = warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(logged).toContain('saving the access token failed');
    expect(logged).toContain('reading the access token failed');
    expect(logged).toContain('keychain unavailable');
  });

  it('a save and a read use the same valid key', async () => {
    const set = jest.spyOn(SecureStore, 'setItemAsync').mockResolvedValueOnce(undefined);
    const get = jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce('tok-123');
    await saveSecureAccessToken('tok-123');
    await expect(readSecureAccessToken()).resolves.toBe('tok-123');
    expect(set).toHaveBeenCalledWith(SECURE_KEYS.accessToken, 'tok-123');
    expect(get).toHaveBeenCalledWith(SECURE_KEYS.accessToken);
  });
});
