/**
 * What the app tells Meta, and what it tells our server about Meta. Pure, so it is tested without the native SDK.
 *
 * From the phone, only registration goes to Meta: it is what an app-promotion campaign optimises on first. The paid-plan
 * Purchase is sent by OUR SERVER once the payment is verified (Conversions API), so it is never double counted and never lost to a
 * killed app. `LoginSuccess` and `AttendanceMarked` stay in the Clickstream page: they say nothing about whether an ad worked.
 */

export type MetaCall = { kind: 'event'; name: string };

type EventParams = Record<string, string | number | boolean> | undefined;

export function toMetaCalls(name: string, _params?: EventParams): MetaCall[] {
  return name === 'CompleteRegistration' ? [{ kind: 'event', name: 'fb_mobile_complete_registration' }] : [];
}

/** What the server needs to match a payment to the ad install (Meta's anonymous id plus the device details its API asks for). */
export interface MetaIdentity {
  anonId: string;
  platform: 'ios' | 'android';
  appVersion: string;
  osVersion: string;
  locale: string;
  timezone: string;
  /** iPhone: always false (no tracking prompt). Android: the advertising id is in use. */
  trackingEnabled: boolean;
}

const cap = (v: string, max: number): string => v.trim().slice(0, max);

/** The `POST /attribution/meta-identity` body. Null when there is no usable anonymous id. */
export function toMetaIdentityBody(i: MetaIdentity): Record<string, string | boolean> | null {
  const anon = cap(i.anonId, 64);
  if (!anon) return null;
  return {
    anon_id: anon,
    platform: i.platform,
    app_version: cap(i.appVersion, 32),
    os_version: cap(i.osVersion, 32),
    locale: cap(i.locale, 32),
    timezone: cap(i.timezone, 64),
    tracking_enabled: i.trackingEnabled,
  };
}
