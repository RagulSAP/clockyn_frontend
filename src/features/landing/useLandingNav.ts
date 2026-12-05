/**
 * Navigation helpers for the landing page (web only).
 *
 *   const { adminLoginHref, onAdminLogin, scrollToSection } = useLandingNav();
 *   <a href={adminLoginHref} onClick={onAdminLogin} data-testid="portal-admin">Admin Login</a>
 *
 * Links are REAL anchors (`href` set, so middle-click / copy-link / "open in new tab" work). The click handler only
 * takes over for a plain left click and then uses the app router, so the browser Back button returns to the landing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

import { env } from '@/config/env';
import { routes, useAppRouter } from '@/lib/navigation';

import type { SectionId } from './content';

/** True for clicks the browser should handle itself (new tab / window, download, non-primary button). */
export function isModifiedClick(e: Pick<ReactMouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'button'>): boolean {
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
}

/** Scroll position captured the moment a link leaves the landing (the document collapses while the next screen mounts, so reading it later is too late). */
export const scrollMemo: { y: number | null } = { y: null };

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Smooth-scroll to a section by id (instant when the user prefers reduced motion). Returns false when the id is not on the page. */
export function scrollToSection(id: string): boolean {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (!el) return false;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  return true;
}

export interface LandingNav {
  adminLoginHref: string;
  staffLoginHref: string;
  /** True only in the browser-test build (`EXPO_PUBLIC_ALLOW_WEB_EMPLOYEE=true`); production never shows a web employee login. */
  showStaffLogin: boolean;
  /** onClick for the Admin Login anchor. */
  onAdminLogin: (e: ReactMouseEvent<HTMLElement>) => void;
  /** onClick for the Employee login anchor (only rendered when `showStaffLogin`). */
  onStaffLogin: (e: ReactMouseEvent<HTMLElement>) => void;
  /** onClick factory for in-page anchors: `<a href="#faq" onClick={onAnchor('faq')}>`. */
  onAnchor: (id: SectionId | 'top', after?: () => void) => (e: ReactMouseEvent<HTMLElement>) => void;
  scrollToSection: typeof scrollToSection;
}

export function useLandingNav(): LandingNav {
  const router = useAppRouter();

  const go = useCallback(
    (route: typeof routes.adminLogin | typeof routes.staffLogin) => (e: ReactMouseEvent<HTMLElement>) => {
      if (isModifiedClick(e)) return;
      e.preventDefault();
      scrollMemo.y = window.scrollY;
      router.push(route);
    },
    [router],
  );

  return useMemo<LandingNav>(
    () => ({
      adminLoginHref: routes.adminLogin,
      staffLoginHref: routes.staffLogin,
      showStaffLogin: env.allowWebEmployee,
      onAdminLogin: go(routes.adminLogin),
      onStaffLogin: go(routes.staffLogin),
      onAnchor: (id, after) => (e) => {
        if (isModifiedClick(e)) return;
        e.preventDefault();
        const run = () => {
          if (id === 'top') window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          else scrollToSection(id);
        };
        if (after) {
          // e.g. closing the mobile menu: its scroll lock must be released before the page can scroll.
          after();
          window.requestAnimationFrame(() => window.requestAnimationFrame(run));
        } else {
          run();
        }
      },
      scrollToSection,
    }),
    [go],
  );
}

/** Becomes true once the page has scrolled past `threshold` px (drives the solid / blurred nav). */
export function useScrolled(threshold = 12): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);
  return scrolled;
}

/**
 * The id of the section that currently crosses a horizontal "reading line" (~35% from the top of the viewport),
 * or null while the hero is on screen. One scroll listener, no layout thrash (reads rects of a handful of elements).
 */
export function useActiveSection(ids: readonly string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    const list = key ? key.split('|') : [];
    let raf = 0;
    const compute = () => {
      raf = 0;
      const line = window.innerHeight * 0.35;
      let current: string | null = null;
      for (const id of list) {
        const el = document.getElementById(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= line && r.bottom > line) current = id;
      }
      setActive((prev) => (prev === current ? prev : current));
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [key]);
  return active;
}
