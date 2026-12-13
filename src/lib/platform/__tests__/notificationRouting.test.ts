import { routes } from '@/config/routes';
import { foregroundLocalNotification, normalizePushData, openEventKey, parseNotificationTarget } from '../notificationRouting';

describe('parseNotificationTarget', () => {
  it('routes punch notifications to the admin home', () => {
    expect(parseNotificationTarget({ type: 'punch_in' })).toEqual({ route: routes.admin.home, params: {} });
    expect(parseNotificationTarget({ type: 'punch_out' })).toEqual({ route: routes.admin.home, params: {} });
  });

  it('routes poll / announcement to the staff home (admin home for role 1)', () => {
    for (const type of ['new_poll', 'poll_approved', 'announcement']) {
      expect(parseNotificationTarget({ type })?.route).toBe(routes.staff.home);
      expect(parseNotificationTarget({ type, role_id: '1' })?.route).toBe(routes.admin.home);
    }
  });

  it('a ticket_resolved push (the ticket feature is gone) opens nothing', () => {
    expect(parseNotificationTarget({ type: 'ticket_resolved' })).toBeNull();
  });

  it('routes chat by role and passes the sender id', () => {
    expect(parseNotificationTarget({ type: 'new_chat_message', role_id: '1', sender_id: 'u9' })).toEqual({
      route: routes.admin.comms.direct,
      params: { userId: 'u9' },
    });
    expect(parseNotificationTarget({ type: 'new_chat_message', role_id: '3' })).toEqual({ route: routes.staff.comms.direct, params: {} });
    // numeric role_id (FCM data is string-only, but be lenient)
    expect(parseNotificationTarget({ type: 'new_chat_message', role_id: 1 })?.route).toBe(routes.admin.comms.direct);
    expect(parseNotificationTarget({ type: 'new_message', role_id: '2' })?.route).toBe(routes.staff.comms.direct);
  });

  it('routes group chat by role and passes the group id', () => {
    expect(parseNotificationTarget({ type: 'new_group_message', role_id: '1', group_id: '12' })).toEqual({
      route: routes.admin.comms.groups,
      params: { groupId: '12' },
    });
    expect(parseNotificationTarget({ type: 'new_group_message' })).toEqual({ route: routes.staff.comms.groups, params: {} });
  });

  it('the signed-in role overrides the payload role', () => {
    expect(parseNotificationTarget({ type: 'new_chat_message', role_id: '3' }, { roleId: 1 })?.route).toBe(routes.admin.comms.direct);
    expect(parseNotificationTarget({ type: 'new_chat_message', role_id: '1' }, { roleId: 3 })?.route).toBe(routes.staff.comms.direct);
  });

  it('routes requests', () => {
    expect(parseNotificationTarget({ type: 'request_submitted' })?.route).toBe(routes.admin.requests.hub);
    expect(parseNotificationTarget({ type: 'request_updated' })?.route).toBe(routes.staff.requests.hub);
  });

  it('returns null for force_logout, unknown, missing or empty payloads', () => {
    expect(parseNotificationTarget({ type: 'force_logout' })).toBeNull();
    expect(parseNotificationTarget({ type: 'something_else' })).toBeNull();
    expect(parseNotificationTarget({})).toBeNull();
    expect(parseNotificationTarget(null)).toBeNull();
    expect(parseNotificationTarget(undefined)).toBeNull();
  });
});

describe('live chat notifications', () => {
  it('a support message opens Live Chat for an admin', () => {
    const data = { type: 'live_chat_message', org_id: 'o1', message_id: 'lcm-1' };
    expect(parseNotificationTarget(data, { roleId: 1 })).toEqual({ route: routes.admin.helpLiveChat, params: {} });
    expect(parseNotificationTarget({ ...data, role_id: '1' })).toEqual({ route: routes.admin.helpLiveChat, params: {} });
  });
  it('opens nothing for managers and staff (the session role wins over the payload)', () => {
    const data = { type: 'live_chat_message', role_id: '1' };
    expect(parseNotificationTarget(data, { roleId: 2 })).toBeNull();
    expect(parseNotificationTarget(data, { roleId: 3 })).toBeNull();
  });
  it('is re-displayed in the foreground with a default title', () => {
    expect(foregroundLocalNotification({ data: { type: 'live_chat_message' } })).toMatchObject({ title: 'Clockyn Support', body: '' });
    expect(foregroundLocalNotification({ data: { type: 'live_chat_message' }, title: 'Priya', body: 'On it' })).toMatchObject({ title: 'Priya', body: 'On it' });
  });
});

describe('normalizePushData', () => {
  it('keeps strings, stringifies numbers/booleans and drops the rest', () => {
    expect(normalizePushData({ a: 'x', b: 2, c: true, d: null, e: { z: 1 }, f: undefined })).toEqual({ a: 'x', b: '2', c: 'true' });
    expect(normalizePushData(null)).toEqual({});
    expect(normalizePushData('nope')).toEqual({});
  });
});

describe('foregroundLocalNotification', () => {
  it('re-displays chat and group messages with the v1 default titles', () => {
    expect(foregroundLocalNotification({ data: { type: 'new_message' } })).toMatchObject({ title: 'New Message', body: '' });
    expect(foregroundLocalNotification({ data: { type: 'new_chat_message' }, title: 'Ann', body: 'hi' })).toMatchObject({ title: 'Ann', body: 'hi' });
    expect(foregroundLocalNotification({ data: { type: 'new_group_message' } })).toMatchObject({ title: 'New Group Message' });
  });
  it('ignores every other type', () => {
    for (const type of ['punch_in', 'announcement', 'request_updated', 'force_logout']) {
      expect(foregroundLocalNotification({ data: { type } })).toBeNull();
    }
  });
});

describe('openEventKey', () => {
  it('prefers the message id', () => {
    expect(openEventKey({ data: {}, messageId: 'm1', source: 'remote' })).toBe('id:m1');
    expect(openEventKey({ data: { type: 't' }, title: 'a', body: 'b', source: 'local' })).toBe('t:t|a|b');
  });
});

describe('broadcast ("Offers & Updates") notifications', () => {
  const data = { type: 'broadcast', broadcast_id: 'bc-1', url: 'https://offers.clockyn.test/festive' };
  it('a tap opens the message detail of the signed-in role (admin area for role 1, staff area otherwise)', () => {
    expect(parseNotificationTarget(data, { roleId: 1 })).toEqual({ route: routes.admin.updates.detail, params: { id: 'bc-1' } });
    expect(parseNotificationTarget(data, { roleId: 2 })).toEqual({ route: routes.staff.updates.detail, params: { id: 'bc-1' } });
    expect(parseNotificationTarget(data, { roleId: 3 })).toEqual({ route: routes.staff.updates.detail, params: { id: 'bc-1' } });
  });
  it('the session role wins over the payload role; without any role the staff screens are used (v1 default)', () => {
    expect(parseNotificationTarget({ ...data, role_id: '3' }, { roleId: 1 })?.route).toBe(routes.admin.updates.detail);
    expect(parseNotificationTarget({ ...data, role_id: '1' })?.route).toBe(routes.admin.updates.detail);
    expect(parseNotificationTarget(data)?.route).toBe(routes.staff.updates.detail);
  });
  it('falls back to the list when the payload has no usable broadcast id', () => {
    expect(parseNotificationTarget({ type: 'broadcast' }, { roleId: 1 })).toEqual({ route: routes.admin.updates.list, params: {} });
    expect(parseNotificationTarget({ type: 'broadcast', broadcast_id: '' }, { roleId: 3 })).toEqual({ route: routes.staff.updates.list, params: {} });
  });
  it('never carries the link: the url of the payload is not a route param', () => {
    expect(JSON.stringify(parseNotificationTarget(data, { roleId: 1 }))).not.toContain('offers.clockyn.test');
  });
  it('is re-displayed in the foreground with the push text and a default title', () => {
    expect(foregroundLocalNotification({ data })).toMatchObject({ title: 'Offers & Updates', body: '', data });
    expect(foregroundLocalNotification({ data, title: 'Festive offer', body: '20% off' })).toMatchObject({ title: 'Festive offer', body: '20% off' });
  });
});
