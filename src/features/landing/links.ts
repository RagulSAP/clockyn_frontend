/**
 * Link helpers for the web landing page. Pure functions (no React, no DOM) so they are unit-tested in
 * `__tests__/links.test.ts`. The landing code never reads `env` directly for links: it goes through here so a
 * malformed or malicious configured value can never become a dead or unsafe link.
 */
import { env } from '@/config/env';

/** The subset of `env` the helpers read (injectable for tests). */
export interface LinkEnv {
  androidStoreUrl: string;
  iosStoreUrl: string;
  privacyPolicyUrl: string;
  supportEmail: string;
  salesEmail: string;
}

/** Served by the web host next to the app (copies of `privacy_policy.html` / `delete-account.html` in the repo root). */
export const PRIVACY_FALLBACK_PATH = '/privacy_policy.html';
export const DELETE_ACCOUNT_PATH = '/delete-account.html';

/** Returns the trimmed URL when it is an absolute http(s) URL without whitespace, otherwise null. */
export function httpUrlOrNull(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export interface StoreLinks {
  /** Google Play URL, or null when not configured / not a valid http(s) URL. */
  android: string | null;
  /** App Store URL, or null when not configured / not a valid http(s) URL. */
  ios: string | null;
}

/** Store URLs from `EXPO_PUBLIC_ANDROID_STORE_URL` / `EXPO_PUBLIC_IOS_STORE_URL`; only http(s) is accepted. */
export function storeLinks(source: Pick<LinkEnv, 'androidStoreUrl' | 'iosStoreUrl'> = env): StoreLinks {
  return { android: httpUrlOrNull(source.androidStoreUrl), ios: httpUrlOrNull(source.iosStoreUrl) };
}

/** True when at least one store is live (used to word the "coming soon" copy). */
export function hasAnyStore(links: StoreLinks = storeLinks()): boolean {
  return links.android !== null || links.ios !== null;
}

/** Privacy policy: the configured http(s) URL, otherwise the static page next to the app. Always opened in a new tab. */
export function privacyUrl(source: Pick<LinkEnv, 'privacyPolicyUrl'> = env): string {
  return httpUrlOrNull(source.privacyPolicyUrl) ?? PRIVACY_FALLBACK_PATH;
}

// `?`, `&`, `#` and `%` are rejected on purpose: they would change the meaning of the `mailto:` query string.
const EMAIL_RE = /^[^\s@<>"',;:?&#%]+@[^\s@<>"',;:?&#%]+\.[^\s@<>"',;:?&#%]+$/;

/** Trimmed address when it looks like one, otherwise null (so the UI can hide the link). */
export function emailOrNull(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return EMAIL_RE.test(value) ? value : null;
}

/** `mailto:` with an optional pre-filled subject / body (percent-encoded). Returns null for an invalid address. */
export function mailtoUrl(address: string | null | undefined, subject?: string, body?: string): string | null {
  const to = emailOrNull(address);
  if (!to) return null;
  const params: string[] = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${to}${params.length ? `?${params.join('&')}` : ''}`;
}

export function supportMailto(subject = 'Clockyn support', source: Pick<LinkEnv, 'supportEmail'> = env): string | null {
  return mailtoUrl(source.supportEmail, subject);
}

export function salesMailto(subject = 'Clockyn: plans for my team', source: Pick<LinkEnv, 'salesEmail'> = env): string | null {
  return mailtoUrl(source.salesEmail, subject);
}

/** Props for an `<a>` that leaves the site: new tab, no opener / referrer leaks. */
export function externalLinkProps(): { target: '_blank'; rel: string } {
  return { target: '_blank', rel: 'noopener noreferrer' };
}

/** Absolute URL for the share image when the portal origin is configured, otherwise the root-relative path. */
export function absoluteAsset(path: string, origin: string = env.webPortalUrl): string {
  const base = httpUrlOrNull(origin);
  if (!base) return path;
  return `${base.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}
