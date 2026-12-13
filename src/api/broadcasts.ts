/**
 * Marketing broadcasts ("Offers & Updates"): the messages the Clockyn team sends from the web console to the app's users
 * (`/broadcasts/*`, bearer token, every role). `user_id` / `org_id` are always the signed-in session's (the hooks read them
 * from the auth store; nothing here is typed by a person). The server decides who receives a message.
 */
import { api } from '@/lib/api/client';
import type { BroadcastInboxQuery, BroadcastMessage, BroadcastPage } from '@/types/api/broadcasts';
import { bool, isRecord, listOf, num, optStr, rec, str } from './mappers/common';
import { ensureSuccess, requireId } from './sharedHelpers';

/** Page size of the inbox (the server caps it too). */
export const BROADCAST_PAGE_SIZE = 20;

const HTTPS_URL = /^https:\/\/\S+$/i;
const HTTP_URL = /^https?:\/\/\S+$/i;

/** A message link is https only (anything else is dropped, so a bad row can never become a button). */
export function safeBroadcastLink(v: unknown): string | null {
  const s = str(v);
  return HTTPS_URL.test(s) ? s : null;
}

const safeImage = (v: unknown): string | null => {
  const s = str(v);
  return HTTP_URL.test(s) ? s : null;
};

/** Maps one wire inbox item to a `BroadcastMessage`. */
export function mapBroadcast(input: unknown): BroadcastMessage {
  const r = rec(input);
  return {
    id: str(r.broadcast_id),
    title: str(r.title),
    body: typeof r.body === 'string' ? r.body.trim() : '',
    imageUrl: safeImage(r.image_url),
    linkUrl: safeBroadcastLink(r.link_url),
    linkLabel: optStr(r.link_label) ?? null,
    sentAt: str(r.sent_at),
    edited: bool(r.edited),
    read: bool(r.read),
  };
}

/** Maps the inbox response; rows without an id are dropped. */
export function mapBroadcastPage(body: unknown): BroadcastPage {
  const raw = isRecord(body) ? body.next_before_id : null;
  const next = raw === null || raw === undefined || raw === '' ? null : num(raw, Number.NaN);
  return {
    items: listOf(body, ['items']).map(mapBroadcast).filter((m) => m.id !== ''),
    nextBeforeId: next !== null && Number.isFinite(next) ? next : null,
  };
}

/** `GET /broadcasts/inbox?user_id=&org_id=&limit=&before_id=`: newest first, paged by `before_id`. */
export async function getInbox(userId: string, orgId: string, opts: BroadcastInboxQuery = {}): Promise<BroadcastPage> {
  const body = await api.get<unknown>('/broadcasts/inbox', {
    user_id: requireId(userId, 'userId'),
    org_id: requireId(orgId, 'orgId'),
    limit: opts.limit ?? BROADCAST_PAGE_SIZE,
    before_id: opts.beforeId ?? undefined,
  });
  return mapBroadcastPage(body);
}

/** `GET /broadcasts/unread-count?user_id=&org_id=`. */
export async function getUnreadCount(userId: string, orgId: string): Promise<number> {
  const body = await api.get<unknown>('/broadcasts/unread-count', { user_id: requireId(userId, 'userId'), org_id: requireId(orgId, 'orgId') });
  return Math.max(0, Math.floor(num(rec(body).unread)));
}

/** `PUT /broadcasts/read`: marks one message read (idempotent; 404 when it is not mine / was deleted). */
export async function markRead(userId: string, orgId: string, broadcastId: string): Promise<void> {
  const body = await api.put<unknown>('/broadcasts/read', {
    user_id: requireId(userId, 'userId'),
    org_id: requireId(orgId, 'orgId'),
    broadcast_id: requireId(broadcastId, 'broadcastId'),
  });
  ensureSuccess(body, 'Could not mark the message as read');
}

/** `PUT /broadcasts/read-all`: marks every message read; resolves with the number of messages updated. */
export async function markAllRead(userId: string, orgId: string): Promise<number> {
  const body = await api.put<unknown>('/broadcasts/read-all', { user_id: requireId(userId, 'userId'), org_id: requireId(orgId, 'orgId') });
  ensureSuccess(body, 'Could not mark the messages as read');
  return Math.max(0, Math.floor(num(rec(body).updated)));
}
