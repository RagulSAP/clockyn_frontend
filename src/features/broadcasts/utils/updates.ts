/**
 * Pure helpers of "Offers & Updates" (marketing broadcasts): which routes a role uses, the safe link rule and the
 * cache edits of the optimistic read updates. No React / router imports (unit-tested).
 */
import type { InfiniteData } from '@tanstack/react-query';

import { ROLE, routes, type AppRoute } from '@/config/routes';
import type { BroadcastMessage, BroadcastPage } from '@/types/api/broadcasts';

export type UpdatesRoutes = { list: AppRoute; detail: AppRoute };

/** Admins use the admin area (web + app); managers and staff the staff area. */
export function updatesRoutesFor(role: number | null | undefined): UpdatesRoutes {
  return role === ROLE.admin ? routes.admin.updates : routes.staff.updates;
}

/** Title of the link button: the label the sender wrote, or "Open link". */
export function linkButtonLabel(message: Pick<BroadcastMessage, 'linkLabel'>): string {
  const label = message.linkLabel?.trim();
  return label ? label : 'Open link';
}

/** Only an https link may be opened (the mapper already drops the rest; this re-checks at the moment of the tap). */
export function isOpenableLink(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https:\/\/\S+$/i.test(url.trim());
}

export type InboxData = InfiniteData<BroadcastPage, unknown>;

/** Every loaded message, newest first (pages are already in order). */
export function flattenInbox(data: InboxData | undefined): BroadcastMessage[] {
  return data ? data.pages.flatMap((p) => p.items) : [];
}

export function findMessage(data: InboxData | undefined, id: string): BroadcastMessage | undefined {
  return flattenInbox(data).find((m) => m.id === id);
}

const mapItems = (data: InboxData, fn: (m: BroadcastMessage) => BroadcastMessage): InboxData => ({
  ...data,
  pages: data.pages.map((p) => ({ ...p, items: p.items.map(fn) })),
});

/** Optimistic: one message becomes read. Returns the same object when nothing changes. */
export function markReadInInbox(data: InboxData | undefined, id: string): InboxData | undefined {
  if (!data || !findMessage(data, id) || findMessage(data, id)?.read) return data;
  return mapItems(data, (m) => (m.id === id ? { ...m, read: true } : m));
}

/** Optimistic: every loaded message becomes read. */
export function markAllReadInInbox(data: InboxData | undefined): InboxData | undefined {
  if (!data || flattenInbox(data).every((m) => m.read)) return data;
  return mapItems(data, (m) => (m.read ? m : { ...m, read: true }));
}

/** Unread count after one message was read: -1 only when it was unread, never below 0. */
export function unreadAfterRead(current: number | undefined, wasUnread: boolean): number | undefined {
  if (current === undefined || !wasUnread) return current;
  return Math.max(0, current - 1);
}

/** Cap of pages the detail screen walks to find a message that is not in the loaded pages (deep link / push tap). */
export const MAX_DETAIL_PAGES = 10;
