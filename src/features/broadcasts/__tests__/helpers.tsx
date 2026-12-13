/** Shared test setup of the "Offers & Updates" tests: wire rows, the mocked API and a signed-in render. */
import type { BroadcastPage } from '@/types/api/broadcasts';

export const wireItem = (id: string, over: Record<string, unknown> = {}) => ({
  broadcast_id: id,
  title: `Title ${id}`,
  body: `Body of ${id}`,
  image_url: null,
  link_url: null,
  link_label: null,
  sent_at: '2026-12-10T05:00:00Z',
  edited: false,
  read: false,
  ...over,
});

/** A mapped page, as `getInbox` resolves it. */
export function page(ids: string[], next: number | null = null, over: (id: string) => Record<string, unknown> = () => ({})): BroadcastPage {
  return {
    items: ids.map((id) => {
      const w = wireItem(id, over(id));
      return {
        id: String(w.broadcast_id),
        title: String(w.title),
        body: String(w.body),
        imageUrl: (w.image_url as string | null) ?? null,
        linkUrl: (w.link_url as string | null) ?? null,
        linkLabel: (w.link_label as string | null) ?? null,
        sentAt: String(w.sent_at),
        edited: Boolean(w.edited),
        read: Boolean(w.read),
      };
    }),
    nextBeforeId: next,
  };
}
