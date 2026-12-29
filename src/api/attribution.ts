/** Ad attribution. `POST /attribution/meta-identity` tells the server which Meta install a signed-in user is, so it can report their payment. */
import { api } from '@/lib/api/client';
import { toMetaIdentityBody, type MetaIdentity } from '@/lib/platform/metaAdsCore';

/** Never throws: a failed call is retried the next time the app starts. Returns whether the server took it. */
export async function postMetaIdentity(identity: MetaIdentity): Promise<boolean> {
  const body = toMetaIdentityBody(identity);
  if (!body) return false;
  try {
    await api.post<unknown>('/attribution/meta-identity', body);
    return true;
  } catch {
    return false;
  }
}
