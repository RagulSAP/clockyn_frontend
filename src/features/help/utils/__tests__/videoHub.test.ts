import type { SupportVideo } from '@/types/api/support';

import {
  DEFAULT_VIDEO_LAYOUT,
  NEW_VIDEO_DAYS,
  cardColumns,
  chunk,
  filterVideos,
  formatDuration,
  formatTotalDuration,
  isNewVideo,
  parseLayout,
  parseWatched,
  spokenDuration,
  withWatched,
} from '../videoHub';

const v = (id: string, name: string, extra: Partial<SupportVideo> = {}): SupportVideo => ({
  id,
  name,
  url: `https://x.example.com/${id}.mp4`,
  durationSeconds: null,
  thumbnailUrl: null,
  description: null,
  createdAt: null,
  ...extra,
});

describe('formatDuration', () => {
  it('writes m:ss under an hour and h:mm:ss from an hour', () => {
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(125)).toBe('2:05');
    expect(formatDuration(600)).toBe('10:00');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
  it('rounds to whole seconds', () => {
    expect(formatDuration(59.6)).toBe('1:00');
  });
  it('says nothing for an unknown length, never 0:00', () => {
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(undefined)).toBe('');
    expect(formatDuration(0)).toBe('');
    expect(formatDuration(-3)).toBe('');
    expect(formatDuration(Number.NaN)).toBe('');
  });
});

describe('spokenDuration', () => {
  it('reads the length out in words', () => {
    expect(spokenDuration(125)).toBe('2 minutes 5 seconds');
    expect(spokenDuration(61)).toBe('1 minute 1 second');
    expect(spokenDuration(3600)).toBe('1 hour');
    expect(spokenDuration(null)).toBe('');
  });
});

describe('formatTotalDuration', () => {
  it('adds the known lengths and writes them short', () => {
    expect(formatTotalDuration([v('1', 'a', { durationSeconds: 30 })])).toBe('30 sec');
    expect(formatTotalDuration([v('1', 'a', { durationSeconds: 400 }), v('2', 'b', { durationSeconds: 320 })])).toBe('12 min');
    expect(formatTotalDuration([v('1', 'a', { durationSeconds: 3900 })])).toBe('1 h 5 min');
    expect(formatTotalDuration([v('1', 'a', { durationSeconds: 3600 })])).toBe('1 h');
  });
  it('is empty when no video has a known length', () => {
    expect(formatTotalDuration([v('1', 'a'), v('2', 'b')])).toBe('');
    expect(formatTotalDuration([])).toBe('');
  });
  it('counts the videos that have a length and ignores the rest', () => {
    expect(formatTotalDuration([v('1', 'a', { durationSeconds: 120 }), v('2', 'b')])).toBe('2 min');
  });
});

describe('isNewVideo', () => {
  const now = Date.parse('2026-12-29T10:00:00Z');
  const day = 24 * 60 * 60 * 1000;
  it('is new for 14 days after it was added', () => {
    expect(isNewVideo(new Date(now - 2 * day).toISOString(), now)).toBe(true);
    expect(isNewVideo(new Date(now - NEW_VIDEO_DAYS * day).toISOString(), now)).toBe(true);
    expect(isNewVideo(new Date(now - (NEW_VIDEO_DAYS + 1) * day).toISOString(), now)).toBe(false);
  });
  it('is never new without a readable time, or when the time is in the future', () => {
    expect(isNewVideo(null, now)).toBe(false);
    expect(isNewVideo('not a date', now)).toBe(false);
    expect(isNewVideo(new Date(now + day).toISOString(), now)).toBe(false);
  });
});

describe('filterVideos', () => {
  const list = [v('1', 'Getting started'), v('2', 'Mark attendance', { description: 'Punch in with your face' }), v('3', 'Payroll')];
  it('keeps everything, in order, for an empty search', () => {
    expect(filterVideos(list, '  ').map((x) => x.id)).toEqual(['1', '2', '3']);
  });
  it('matches the name or the description, ignoring case', () => {
    expect(filterVideos(list, 'PAY').map((x) => x.id)).toEqual(['3']);
    expect(filterVideos(list, 'face').map((x) => x.id)).toEqual(['2']);
    expect(filterVideos(list, 'zzz')).toEqual([]);
  });
});

describe('layout, columns, rows and the watched list', () => {
  it('falls back to cards for anything unknown', () => {
    expect(parseLayout('list')).toBe('list');
    expect(parseLayout('cards')).toBe('cards');
    expect(parseLayout('grid')).toBe(DEFAULT_VIDEO_LAYOUT);
    expect(parseLayout(null)).toBe('cards');
  });
  it('puts 2 cards on a phone, 3 on a large phone or tablet and 4 on wide screens', () => {
    expect(cardColumns(0)).toBe(2);
    expect(cardColumns(390)).toBe(2);
    expect(cardColumns(600)).toBe(3);
    expect(cardColumns(900)).toBe(4);
  });
  it('splits a list into rows', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(chunk([1, 2], 0)).toEqual([[1], [2]]);
  });
  it('adds a watched id once and ignores damaged storage', () => {
    expect(withWatched(['1'], '2')).toEqual(['1', '2']);
    expect(withWatched(['1', '2'], '2')).toEqual(['1', '2']);
    expect(parseWatched(['1', 2, null, '3'])).toEqual(['1', '3']);
    expect(parseWatched('oops')).toEqual([]);
    expect(parseWatched(null)).toEqual([]);
  });
});
