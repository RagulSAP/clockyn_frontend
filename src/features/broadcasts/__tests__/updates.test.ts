import { routes } from '@/config/routes';
import type { BroadcastMessage } from '@/types/api/broadcasts';
import {
  findMessage,
  flattenInbox,
  isOpenableLink,
  linkButtonLabel,
  markAllReadInInbox,
  markReadInInbox,
  unreadAfterRead,
  updatesRoutesFor,
  type InboxData,
} from '../utils/updates';

const msg = (id: string, read: boolean): BroadcastMessage => ({
  id,
  title: id,
  body: 'b',
  imageUrl: null,
  linkUrl: null,
  linkLabel: null,
  sentAt: '2026-12-01T00:00:00Z',
  edited: false,
  read,
});
const data = (): InboxData => ({
  pages: [
    { items: [msg('a', false), msg('b', true)], nextBeforeId: 5 },
    { items: [msg('c', false)], nextBeforeId: null },
  ],
  pageParams: [undefined, 5],
});

describe('updatesRoutesFor', () => {
  it('admins use the admin area, managers and staff the staff area', () => {
    expect(updatesRoutesFor(1)).toBe(routes.admin.updates);
    expect(updatesRoutesFor(2)).toBe(routes.staff.updates);
    expect(updatesRoutesFor(3)).toBe(routes.staff.updates);
    expect(updatesRoutesFor(null)).toBe(routes.staff.updates);
  });
});

describe('link rules', () => {
  it('the button shows the sender label or "Open link"', () => {
    expect(linkButtonLabel({ linkLabel: 'Claim the offer' })).toBe('Claim the offer');
    expect(linkButtonLabel({ linkLabel: '   ' })).toBe('Open link');
    expect(linkButtonLabel({ linkLabel: null })).toBe('Open link');
  });
  it('only https can be opened', () => {
    expect(isOpenableLink('https://a.example/x')).toBe(true);
    expect(isOpenableLink('http://a.example/x')).toBe(false);
    expect(isOpenableLink('javascript:alert(1)')).toBe(false);
    expect(isOpenableLink(null)).toBe(false);
    expect(isOpenableLink('')).toBe(false);
  });
});

describe('inbox cache edits', () => {
  it('flattens pages in order and finds a message on any page', () => {
    expect(flattenInbox(data()).map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(flattenInbox(undefined)).toEqual([]);
    expect(findMessage(data(), 'c')?.id).toBe('c');
    expect(findMessage(data(), 'zzz')).toBeUndefined();
  });

  it('marks one message read without touching the others or the cursors', () => {
    const next = markReadInInbox(data(), 'c');
    expect(flattenInbox(next).map((m) => m.read)).toEqual([false, true, true]);
    expect(next?.pages.map((p) => p.nextBeforeId)).toEqual([5, null]);
    expect(next?.pageParams).toEqual([undefined, 5]);
  });

  it('returns the same object when nothing changes (no needless re-render)', () => {
    const d = data();
    expect(markReadInInbox(d, 'b')).toBe(d);
    expect(markReadInInbox(d, 'unknown')).toBe(d);
    expect(markReadInInbox(undefined, 'a')).toBeUndefined();
    const allRead = markAllReadInInbox(d);
    expect(markAllReadInInbox(allRead)).toBe(allRead);
  });

  it('marks everything loaded read', () => {
    expect(flattenInbox(markAllReadInInbox(data())).every((m) => m.read)).toBe(true);
  });

  it('the unread count drops by one only for a message that was unread, never below 0', () => {
    expect(unreadAfterRead(3, true)).toBe(2);
    expect(unreadAfterRead(3, false)).toBe(3);
    expect(unreadAfterRead(0, true)).toBe(0);
    expect(unreadAfterRead(undefined, true)).toBeUndefined();
  });
});
