import type { MetaIdentity } from './metaAdsCore';

/** Web: no Meta SDK in a browser; the native file (`metaAds.native.ts`) does the work on iPhone and Android. */
export async function initMetaAds(): Promise<boolean> {
  return false;
}

export async function getMetaIdentity(): Promise<MetaIdentity | null> {
  return null;
}

export async function getDeviceIdentity(): Promise<MetaIdentity | null> {
  return null;
}
