import { cleanAdvertisingId, toMetaCalls, toMetaIdentityBody } from '../metaAdsCore';

describe('toMetaCalls', () => {
  it('leaves registration to the server (an SDK copy could not be de-duplicated, so Meta would count it twice)', () => {
    expect(toMetaCalls('CompleteRegistration')).toEqual([]);
  });

  it('sends the free trial that starts with registration', () => {
    expect(toMetaCalls('StartTrial')).toEqual([{ kind: 'event', name: 'StartTrial' }]);
  });

  it('sends every staff addition with the staff count, and only a count', () => {
    expect(toMetaCalls('StaffAdded', { staff_count: 4 })).toEqual([{ kind: 'event', name: 'StaffAdded', params: { staff_count: 4 } }]);
    expect(toMetaCalls('StaffAdded', { staff_count: 4.9 })).toEqual([{ kind: 'event', name: 'StaffAdded', params: { staff_count: 4 } }]);
    // A malformed count (or any other param, such as a name) never reaches Meta.
    expect(toMetaCalls('StaffAdded', { staff_count: 'Asha Verma' })).toEqual([{ kind: 'event', name: 'StaffAdded' }]);
    expect(toMetaCalls('StaffAdded', { staff_count: Number.NaN })).toEqual([{ kind: 'event', name: 'StaffAdded' }]);
    expect(toMetaCalls('StaffAdded', { staff_count: 2, name: 'Asha Verma', phone: '9876543210' })).toEqual([{ kind: 'event', name: 'StaffAdded', params: { staff_count: 2 } }]);
  });

  it('leaves the two once-per-company milestones to the server', () => {
    expect(toMetaCalls('CompanyActivated')).toEqual([]);
    expect(toMetaCalls('FirstPunchIn')).toEqual([]);
    expect(toMetaCalls('FirstPunchIn', { company: 'Acme Traders' })).toEqual([]);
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

describe('advertising id', () => {
  const base = { anonId: 'abc-123', platform: 'ios' as const, appVersion: '1.2.3', osVersion: '17.2', locale: 'en-IN', timezone: 'Asia/Kolkata' };
  const id = 'E9228286-4C4E-4789-9D95-15827DCB291B';

  it('drops absent and all-zero ids', () => {
    expect(cleanAdvertisingId(null)).toBeUndefined();
    expect(cleanAdvertisingId('')).toBeUndefined();
    expect(cleanAdvertisingId('00000000-0000-0000-0000-000000000000')).toBeUndefined();
    expect(cleanAdvertisingId(id)).toBe(id);
  });

  it('sends madid only when tracking is allowed', () => {
    expect(toMetaIdentityBody({ ...base, trackingEnabled: true, madid: id })?.madid).toBe(id);
    expect(toMetaIdentityBody({ ...base, trackingEnabled: false, madid: id })).not.toHaveProperty('madid');
    expect(toMetaIdentityBody({ ...base, trackingEnabled: true, madid: '00000000-0000-0000-0000-000000000000' })).not.toHaveProperty('madid');
  });
});
