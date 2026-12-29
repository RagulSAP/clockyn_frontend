/** Pure helpers of the Video Hub screen (no React, no native modules), so they are unit-tested directly. */
import type { SupportVideo } from '@/types/api/support';

export type VideoLayout = 'cards' | 'list';
export const DEFAULT_VIDEO_LAYOUT: VideoLayout = 'cards';

/** A video counts as "New" for this many days after it was added. */
export const NEW_VIDEO_DAYS = 14;
/** The search box only appears from this many videos on: with fewer, scrolling is quicker than typing. */
export const SEARCH_FROM = 6;

export function parseLayout(value: string | null | undefined): VideoLayout {
  return value === 'list' || value === 'cards' ? value : DEFAULT_VIDEO_LAYOUT;
}

/** `m:ss` under an hour, `h:mm:ss` from an hour. Empty for an unknown length (never "0:00"). */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Spoken form for screen readers: "2 minutes 5 seconds". Empty for an unknown length. */
export function spokenDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const part = (n: number, unit: string) => (n > 0 ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  return [part(h, 'hour'), part(m, 'minute'), part(s, 'second')].filter(Boolean).join(' ');
}

/** Total running time of a set of videos in words: "45 sec", "12 min", "1 h 5 min". Empty when no length is known. */
export function formatTotalDuration(videos: readonly SupportVideo[]): string {
  const total = videos.reduce((sum, v) => sum + (v.durationSeconds ?? 0), 0);
  if (total <= 0) return '';
  if (total < 60) return `${Math.round(total)} sec`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Added within the last NEW_VIDEO_DAYS days. A missing or unreadable time is never "new". */
export function isNewVideo(createdAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!createdAt) return false;
  const t = Date.parse(createdAt);
  if (Number.isNaN(t)) return false;
  const age = now - t;
  return age >= 0 && age <= NEW_VIDEO_DAYS * 24 * 60 * 60 * 1000;
}

/** Case-insensitive match on the name or the description. An empty search keeps everything, in the server's order. */
export function filterVideos(videos: readonly SupportVideo[], query: string): SupportVideo[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...videos];
  return videos.filter((v) => v.name.toLowerCase().includes(q) || (v.description ?? '').toLowerCase().includes(q));
}

/** How many cards sit side by side for a container width (phone 2, large phone/small tablet 3, wide 4). */
export function cardColumns(width: number): number {
  if (width >= 900) return 4;
  if (width >= 600) return 3;
  return 2;
}

/** The "Watched" ids with `id` added (no duplicates, newest last). */
export function withWatched(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? [...ids] : [...ids, id];
}

/** Ids from storage: only strings survive, so a damaged value never breaks the screen. */
export function parseWatched(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** Splits a list into rows of `size` (the last row may be shorter). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return rows;
}
