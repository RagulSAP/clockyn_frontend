import { api } from '@/lib/api/client';
import { getInbox, getUnreadCount, mapBroadcast, mapBroadcastPage, markAllRead, markRead, safeBroadcastLink } from '../broadcasts';

jest.mock('@/lib/api/client', () => jest.requireActual('../testUtils/apiMock').clientMock());

const mocked = api as unknown as Record<'get' | 'post' | 'put' | 'delete' | 'upload', jest.Mock>;

beforeEach(() => {
  Object.values(mocked).forEach((m) => m.mockReset());
});

const wire = (over: Record<string, unknown> = {}) => ({
  broadcast_id: 'bc-1',
  title: ' Festive offer ',
  body: 'Upgrade to Prime and save 20%.',
  image_url: 'https://cdn.clockyn.test/p.png?sig=1',
  link_url: 'https://offers.clockyn.test/festive',
  link_label: 'Claim the offer',
  sent_at: '2026-12-12T05:14:21Z',
  edited: false,
  read: false,
  ...over,
});

describe('mapBroadcast', () => {
  it('maps a full message', () => {
    expect(mapBroadcast(wire())).toEqual({
      id: 'bc-1',
      title: 'Festive offer',
      body: 'Upgrade to Prime and save 20%.',
      imageUrl: 'https://cdn.clockyn.test/p.png?sig=1',
      linkUrl: 'https://offers.clockyn.test/festive',
      linkLabel: 'Claim the offer',
      sentAt: '2026-12-12T05:14:21Z',
      edited: false,
      read: false,
    });
  });

  it('treats missing optional fields as null and flags as false', () => {
    expect(mapBroadcast({ broadcast_id: 'x', title: 'T', body: 'B', sent_at: '2026-01-01T00:00:00Z' })).toMatchObject({
      imageUrl: null,
      linkUrl: null,
      linkLabel: null,
      edited: false,
      read: false,
    });
    expect(mapBroadcast(wire({ link_label: '  ', image_url: '' }))).toMatchObject({ linkLabel: null, imageUrl: null });
    expect(mapBroadcast(null)).toMatchObject({ id: '', title: '', body: '' });
  });

  it('keeps the line breaks of the text and reads 1 / "true" as true', () => {
    expect(mapBroadcast(wire({ body: 'one\n\ntwo', edited: 1, read: 'true' }))).toMatchObject({ body: 'one\n\ntwo', edited: true, read: true });
  });

  it('only an https link becomes a link; only http(s) pictures are kept', () => {
    expect(safeBroadcastLink('https://a.example/x')).toBe('https://a.example/x');
    for (const bad of ['http://a.example', 'javascript:alert(1)', 'intent://x#Intent;end', 'tel:100', '//a.example', 'https://', 'https://a b', '', null, undefined, 5]) {
      expect(safeBroadcastLink(bad)).toBeNull();
    }
    expect(mapBroadcast(wire({ link_url: 'javascript:alert(1)' })).linkUrl).toBeNull();
    expect(mapBroadcast(wire({ image_url: 'file:///etc/passwd' })).imageUrl).toBeNull();
  });
});

describe('mapBroadcastPage', () => {
  it('maps items and the next page cursor; rows without an id are dropped', () => {
    const page = mapBroadcastPage({ items: [wire(), wire({ broadcast_id: '' }), wire({ broadcast_id: 'bc-2' })], next_before_id: 41 });
    expect(page.items.map((m) => m.id)).toEqual(['bc-1', 'bc-2']);
    expect(page.nextBeforeId).toBe(41);
  });
  it('no cursor (null / missing / junk) means no more pages', () => {
    expect(mapBroadcastPage({ items: [], next_before_id: null }).nextBeforeId).toBeNull();
    expect(mapBroadcastPage({ items: [] }).nextBeforeId).toBeNull();
    expect(mapBroadcastPage({ items: [], next_before_id: 'x' }).nextBeforeId).toBeNull();
    expect(mapBroadcastPage('nope')).toEqual({ items: [], nextBeforeId: null });
  });
});

describe('endpoints', () => {
  it('getInbox sends the session ids, the page size and the cursor', async () => {
    mocked.get.mockResolvedValue({ items: [wire()], next_before_id: null });
    const page = await getInbox('u1', 'o1');
    expect(mocked.get).toHaveBeenCalledWith('/broadcasts/inbox', { user_id: 'u1', org_id: 'o1', limit: 20, before_id: undefined });
    expect(page.items).toHaveLength(1);
    await getInbox('u1', 'o1', { limit: 5, beforeId: 77 });
    expect(mocked.get).toHaveBeenLastCalledWith('/broadcasts/inbox', { user_id: 'u1', org_id: 'o1', limit: 5, before_id: 77 });
  });

  it('refuses to call without a user or organisation (ids come from the session only)', async () => {
    await expect(getInbox('', 'o1')).rejects.toThrow('userId is required');
    await expect(getUnreadCount('u1', ' ')).rejects.toThrow('orgId is required');
    await expect(markRead('u1', 'o1', '')).rejects.toThrow('broadcastId is required');
    await expect(markAllRead('', '')).rejects.toThrow();
    expect(mocked.get).not.toHaveBeenCalled();
    expect(mocked.put).not.toHaveBeenCalled();
  });

  it('getUnreadCount reads `unread` (never negative or fractional)', async () => {
    mocked.get.mockResolvedValue({ unread: 3 });
    await expect(getUnreadCount('u1', 'o1')).resolves.toBe(3);
    expect(mocked.get).toHaveBeenCalledWith('/broadcasts/unread-count', { user_id: 'u1', org_id: 'o1' });
    mocked.get.mockResolvedValue({ unread: -4 });
    await expect(getUnreadCount('u1', 'o1')).resolves.toBe(0);
    mocked.get.mockResolvedValue({});
    await expect(getUnreadCount('u1', 'o1')).resolves.toBe(0);
  });

  it('markRead / markAllRead PUT the ids and surface a failed envelope', async () => {
    mocked.put.mockResolvedValue({ success: true });
    await markRead('u1', 'o1', 'bc-1');
    expect(mocked.put).toHaveBeenCalledWith('/broadcasts/read', { user_id: 'u1', org_id: 'o1', broadcast_id: 'bc-1' });
    mocked.put.mockResolvedValue({ success: true, updated: 5 });
    await expect(markAllRead('u1', 'o1')).resolves.toBe(5);
    expect(mocked.put).toHaveBeenLastCalledWith('/broadcasts/read-all', { user_id: 'u1', org_id: 'o1' });
    mocked.put.mockResolvedValue({ success: false, message: 'nope' });
    await expect(markRead('u1', 'o1', 'bc-1')).rejects.toThrow();
  });
});
