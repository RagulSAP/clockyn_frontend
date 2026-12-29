/**
 * What the app tells Meta, and what it tells our server about Meta. Pure, so it is tested without the native SDK.
 *
 * From the phone these go to Meta, each only after the server confirmed it: the registration (what an app-promotion campaign
 * optimises on first), the free trial that starts with it, every staff addition (with the staff count), and the two once-per-company
 * milestones (activation, first punch-in). The paid-plan Purchase is sent by OUR SERVER once the payment is verified (Conversions
 * API), so it is never double counted and never lost to a killed app. `LoginSuccess`, `AttendanceMarked` and `Subscribe` stay in
 * the Clickstream page: they say nothing about whether an ad worked.
 *
 * Event parameters are numbers only (`staff_count`): never a name, email, phone number or company name.
 */

export type MetaParams = Record<string, number>;
export type MetaCall = { kind: 'event'; name: string; params?: MetaParams };

type EventParams = Record<string, string | number | boolean> | undefined;

/** Meta's own standard event names where one exists (`fb_mobile_complete_registration`, `StartTrial`), our own names otherwise. */
const FORWARDED: Record<string, string> = {
  CompleteRegistration: 'fb_mobile_complete_registration',
  StartTrial: 'StartTrial',
  StaffAdded: 'StaffAdded',
  CompanyActivated: 'CompanyActivated',
  FirstPunchIn: 'FirstPunchIn',
};

export function toMetaCalls(name: string, params?: EventParams): MetaCall[] {
  const metaName = FORWARDED[name];
  if (!metaName) return [];
  if (name === 'StaffAdded') {
    const n = params?.staff_count;
    // A count or nothing: a malformed value must not reach Meta as text.
    return [{ kind: 'event', name: metaName, ...(typeof n === 'number' && Number.isFinite(n) && n >= 0 ? { params: { staff_count: Math.trunc(n) } } : {}) }];
  }
  return [{ kind: 'event', name: metaName }];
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
