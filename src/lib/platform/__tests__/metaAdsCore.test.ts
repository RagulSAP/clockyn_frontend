import { toMetaCalls, toMetaIdentityBody } from '../metaAdsCore';

describe('toMetaCalls', () => {
  it('sends registration as the Meta standard event', () => {
    expect(toMetaCalls('CompleteRegistration')).toEqual([{ kind: 'event', name: 'fb_mobile_complete_registration' }]);
  });

  it('leaves the paid-plan purchase to the server', () => {
    expect(toMetaCalls('Subscribe')).toEqual([]);
    expect(toMetaCalls('Subscribe', { value: 2360, currency: 'INR' })).toEqual([]);
  });

  it('keeps sign-in and attendance events out of Meta', () => {
    expect(toMetaCalls('LoginSuccess')).toEqual([]);
    expect(toMetaCalls('AttendanceMarked', { action: 'checkin' })).toEqual([]);
    expect(toMetaCalls('AppOpened')).toEqual([]);
  });
});

describe('toMetaIdentityBody', () => {
  const base = { anonId: 'abc-123', platform: 'android' as const, appVersion: '1.2.3', osVersion: '34', locale: 'en-IN', timezone: 'Asia/Kolkata', trackingEnabled: true };

  it('maps to the wire body', () => {
    expect(toMetaIdentityBody(base)).toEqual({
      anon_id: 'abc-123', platform: 'android', app_version: '1.2.3', os_version: '34', locale: 'en-IN', timezone: 'Asia/Kolkata', tracking_enabled: true,
    });
  });

  it('sends nothing without an anonymous id, and caps long values', () => {
    expect(toMetaIdentityBody({ ...base, anonId: '  ' })).toBeNull();
    expect(toMetaIdentityBody({ ...base, anonId: 'x'.repeat(100) })?.anon_id).toHaveLength(64);
  });
});
