/**
 * DTOs of the marketing broadcasts ("Offers & Updates"), `src/api/broadcasts.ts`. camelCase; timestamps ISO-8601 UTC.
 * Not to be confused with the org-level announcements (`types/api/announcements.ts`).
 */

/** One message of the signed-in user's inbox. */
export interface BroadcastMessage {
  /** `broadcast_id` (uuid string). */
  id: string;
  title: string;
  /** Full text (the list clamps it to 3 lines). */
  body: string;
  /** Presigned picture URL (http / https), or null. */
  imageUrl: string | null;
  /** https link of the message, or null. Never opened automatically. */
  linkUrl: string | null;
  /** Label of the link button; null = "Open link". */
  linkLabel: string | null;
  /** `last_sent_at` of the broadcast (re-sent after an edit). */
  sentAt: string;
  /** The message was edited after it was first sent. */
  edited: boolean;
  read: boolean;
}

/** `GET /broadcasts/inbox`: one page, newest first. */
export interface BroadcastPage {
  items: BroadcastMessage[];
  /** Recipient-row id to pass as `before_id` for the next page; null = no more pages. */
  nextBeforeId: number | null;
}

export interface BroadcastInboxQuery {
  limit?: number;
  beforeId?: number | null;
}
