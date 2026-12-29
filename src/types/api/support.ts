/** DTOs of the Support tab (`src/api/support.ts`): guide videos and FAQs. */

/** A Video Hub guide video (`GET /support/videos`); `url` is a presigned S3 link that expires after a few hours. */
export interface SupportVideo {
  id: string;
  name: string;
  url: string;
  /** Length in whole seconds, read in the browser when the operator uploaded the video. Null for older videos and when it could not be read. */
  durationSeconds: number | null;
  /** Presigned link of the cover picture, or null (the app then draws a placeholder). */
  thumbnailUrl: string | null;
  /** One or two lines the operator wrote about the video, or null. */
  description: string | null;
  /** ISO-8601 time the video was added, or null: it drives the "New" badge. */
  createdAt: string | null;
}

/** An FAQ of the Support > FAQ screen (`GET /support/faqs`, active ones only, already in display order). */
export interface SupportFaq {
  id: string;
  /** Top-level group (the tiles of the FAQ landing). `faq_bucket` on the wire, 'General' when missing. */
  bucket: string;
  /** Sub-topic inside the bucket. */
  category: string;
  question: string;
  /** Plain text; `\n` is a line break. */
  answer: string;
}
