/**
 * Support API: `/support/*` for the Support tab. The guide videos of the Video Hub, the FAQ list and the "video opened" ping.
 * (The old support-ticket screen and its endpoints are gone: Live Chat replaces them.)
 */
import { api } from '@/lib/api/client';
import type { SupportFaq, SupportVideo } from '@/types/api/support';
import { listOf, num, optStr, str } from './mappers/common';
import { requireId, seg } from './sharedHelpers';

/** Whole seconds, or null when missing, zero, negative or not a number (an unknown length is shown as nothing, never as 0:00). */
function videoDuration(v: unknown): number | null {
  const n = num(v, 0);
  return n > 0 ? Math.round(n) : null;
}

function httpUrl(v: unknown): string | null {
  const s = str(v);
  return /^https?:\/\//i.test(s) ? s : null;
}

/** The server's time text as given, or null when it is not a real date. */
function isoTime(v: unknown): string | null {
  const s = str(v);
  return s !== '' && !Number.isNaN(Date.parse(s)) ? s : null;
}

/** `GET /support/videos` — the Video Hub: active guide videos only (the server hides status 0) with presigned playback URLs. */
export async function listSupportVideos(): Promise<SupportVideo[]> {
  const body = await api.get<unknown>('/support/videos');
  return listOf(body)
    .map((r) => ({
      id: str(r.id),
      name: str(r.name).trim(),
      url: str(r.url),
      durationSeconds: videoDuration(r.duration_seconds),
      thumbnailUrl: httpUrl(r.thumbnail_url),
      description: optStr(r.description) ?? null,
      createdAt: isoTime(r.created_at),
    }))
    .filter((v) => v.name !== '' && /^https?:\/\//i.test(v.url));
}

/** `GET /support/faqs` — the Support > FAQ list: active FAQs only, in display order (sort order, then id). Entries without a question or answer are dropped; a missing bucket or category becomes 'General'. */
export async function listFaqs(): Promise<SupportFaq[]> {
  const body = await api.get<unknown>('/support/faqs');
  return listOf(body)
    .map((r) => ({
      id: str(r.id),
      bucket: str(r.faq_bucket).trim() || 'General',
      category: str(r.category).trim() || 'General',
      question: str(r.question).trim(),
      answer: str(r.answer).replace(/\r\n?/g, '\n').trim(),
    }))
    .filter((f) => f.question !== '' && f.answer !== '');
}

/** `POST /support/videos/{id}/view` `{user_id, org_id}` — tells the server a guide video was opened (operators see it on their Video Views page). */
export async function recordVideoView(videoId: string, input: { userId: string; orgId: string }): Promise<void> {
  await api.post<unknown>(`/support/videos/${seg(requireId(videoId, 'videoId'))}/view`, { user_id: input.userId, org_id: input.orgId });
}
