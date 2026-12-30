import { useEffect } from 'react';

import { postMetaIdentity } from '@/api/attribution';
import { getDeviceIdentity, initMetaAds } from '@/lib/platform/metaAds';
import { useSession } from '@/store/auth';

/**
 * Starts Meta measurement at the first launch, signed in or not: the install is what an app-promotion campaign pays for.
 * Once someone is signed in, sends full device identity to the server so CAPI milestone events (CompleteRegistration,
 * CompanyActivated, FirstPunchIn) can be sent with real extinfo. Works even when the Meta SDK is not configured in
 * the build: falls back to a stable UUID stored in the keychain as the anonymous id.
 */
export function useMetaAds(): void {
  const userId = useSession()?.userId ?? null;
  useEffect(() => {
    void initMetaAds();
  }, []);
  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const identity = await getDeviceIdentity();
      if (identity) await postMetaIdentity(identity);
    })();
  }, [userId]);
}
