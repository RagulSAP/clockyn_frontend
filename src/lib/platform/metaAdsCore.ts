/**
 * What the app tells Meta, and what it tells our server about Meta. Pure, so it is tested without the native SDK.
 *
 * From the phone these go to Meta, each only after the server confirmed it: the free trial that starts with registration and every
 * staff addition (with the staff count). The registration (CompleteRegistration), the two once-per-company milestones (CompanyActivated,
 * FirstPunchIn) and the paid-plan Purchase are sent by OUR SERVER (Conversions API, services/meta_capi.py) and NOT from the phone:
 * react-native-fbsdk-next has no event_id / de-duplication parameter (checked in v13.4.3: no such name anywhere in its source), so an
 * SDK copy could not be matched to the server copy and Meta would count each milestone twice. The server path is also not lost to a
 * killed app or a declined tracking prompt. `LoginSuccess`, `AttendanceMarked` and `Subscribe` stay in the Clickstream page: they
 * say nothing about whether an ad worked.
 *
 * Event parameters are numbers only (`staff_count`): never a name, email, phone number or company name.
 */

export type MetaParams = Record<string, number>;
export type MetaCall = { kind: 'event'; name: string; params?: MetaParams };

type EventParams = Record<string, string | number | boolean> | undefined;

/** Only events the server does NOT send to Meta. CompleteRegistration / CompanyActivated / FirstPunchIn / Purchase are server-side only. */
const FORWARDED: Record<string, string> = {
  StartTrial: 'StartTrial',
  StaffAdded: 'StaffAdded',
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
  deviceModel?: string;      // extinfo[5]: "Pixel 7", "SM-S918B", etc. iOS needs expo-device.
  locale: string;
  timezone: string;
  timezoneAbbr?: string;     // extinfo[7]: "IST", "GMT+5:30"
  /** iPhone: the App Tracking Transparency answer. Android: true only when an advertising id could be read (ad personalisation allowed). */
  trackingEnabled: boolean;
  /** Android advertising id / iOS IDFA. Only set when tracking is allowed; never stored on the phone, never logged. */
  madid?: string;
  screenWidth?: string;      // extinfo[9]: screen pixels
  screenHeight?: string;     // extinfo[10]: screen pixels
  screenDensity?: string;    // extinfo[11]: logical density (PixelRatio)
  storageTotalGb?: string;   // extinfo[13]: total disk GB
  storageFreeGb?: string;    // extinfo[14]: free disk GB
}

const cap = (v: string, max: number): string => v.trim().slice(0, max);

/** An advertising id as the OS returns it, or undefined when absent or all zeros (what a user who opted out gets). */
export function cleanAdvertisingId(raw: string | null | undefined): string | undefined {
  const id = (raw ?? '').trim();
  return id && id.replace(/[-0]/g, '') ? id : undefined;
}

/** The `POST /attribution/meta-identity` body. Null when there is no usable anonymous id. */
export function toMetaIdentityBody(i: MetaIdentity): Record<string, string | boolean> | null {
  const anon = cap(i.anonId, 64);
  if (!anon) return null;
  const body: Record<string, string | boolean> = {
    anon_id: anon,
    platform: i.platform,
    app_version: cap(i.appVersion, 32),
    os_version: cap(i.osVersion, 32),
    locale: cap(i.locale, 32),
    timezone: cap(i.timezone, 64),
    tracking_enabled: i.trackingEnabled,
  };
  if (i.deviceModel)   body.device_model   = cap(i.deviceModel, 100);
  if (i.timezoneAbbr)  body.timezone_abbr  = cap(i.timezoneAbbr, 20);
  if (i.screenWidth)   body.screen_width   = cap(i.screenWidth, 10);
  if (i.screenHeight)  body.screen_height  = cap(i.screenHeight, 10);
  if (i.screenDensity) body.screen_density = cap(i.screenDensity, 10);
  if (i.storageTotalGb) body.storage_total = cap(i.storageTotalGb, 10);
  if (i.storageFreeGb)  body.storage_free  = cap(i.storageFreeGb, 10);
  // The advertising id leaves the phone only with the user's permission.
  const madid = i.trackingEnabled ? cleanAdvertisingId(i.madid) : undefined;
  if (madid) body.madid = cap(madid, 64);
  return body;
}
