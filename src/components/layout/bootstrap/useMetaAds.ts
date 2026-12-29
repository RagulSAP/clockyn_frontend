import { useEffect } from 'react';

import { postMetaIdentity } from '@/api/attribution';
import { getMetaIdentity, initMetaAds } from '@/lib/platform/metaAds';
import { useSession } from '@/store/auth';

/**
 * Starts Meta measurement at the first launch, signed in or not: the install is what an app-promotion campaign pays for.
 * Once someone is signed in, tells the server their Meta anonymous id (the server sends the paid-plan Purchase to Meta).
 */
export function useMetaAds(): void {
  const userId = useSession()?.userId ?? null;
  useEffect(() => {
    void initMetaAds();
  }, []);
  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const identity = await getMetaIdentity();
      if (identity) await postMetaIdentity(identity);
    })();
  }, [userId]);
}
