/**
 * Web landing page (route `/` on web only, via src/app/index.web.tsx). Composes the sections in the order of the spec.
 *
 * - Signed-in users are redirected to their role home exactly like WelcomeScreen (`useRootRedirect`).
 * - The sign-out reason (forced / deleted) is read once on mount, shown in a dismissible notice (testID `signout-notice`)
 *   and cleared from the store so it never lingers.
 * - Page scroll: the Expo web shell fixes <body> to the viewport (`overflow: hidden`). While this screen is focused we add
 *   `lp-doc` to <html> (see base.css) so the DOCUMENT scrolls normally (sticky nav, mobile address-bar collapse, anchors).
 *   The class is removed when the screen loses focus (Admin Login pushes /admin-login on top of it) and the scroll
 *   position is restored on Back.
 * - Everything below `[data-lp-root]` uses plain DOM + `lp-` prefixed CSS; modals portal into `[data-lp-root]` and make
 *   `.lp-page` inert while open (components/Modal.tsx).
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Redirect, useIsFocused, type Href } from 'expo-router';
import Head from 'expo-router/head';

import { brand } from '@/config/brand';
import { useRootRedirect } from '@/hooks';
import { signOutNoticeMessage, useUiStore } from '@/store/ui';

import { navCopy, navItems, type SectionId } from './content';
import { DownloadModal } from './components/DownloadModal';
import { Icon } from './components/Icon';
import { Nav } from './components/Nav';
import { absoluteAsset } from './links';
import { scrollMemo, scrollToSection } from './useLandingNav';
import { Benefits } from './sections/Benefits';
import { Faq } from './sections/Faq';
import { FinalCta } from './sections/FinalCta';
import { Footer } from './sections/Footer';
import { Hero } from './sections/Hero';
import { HowItWorks } from './sections/HowItWorks';
import { Referral } from './sections/Referral';
import { Roles } from './sections/Roles';
import { Security } from './sections/Security';
import { Showcase } from './sections/Showcase';
import './styles/base.css';

const TITLE = 'Clockyn: attendance, payroll and team management';
const DESCRIPTION =
  'Clockyn is the app for face-verified attendance, team locations on a map, payroll, requests and team chat. Start with a free 1-month trial.';

/** Lets the document scroll while the landing is the focused screen; restores the scroll position when it comes back. */
function useDocumentScroll(focused: boolean): void {
  const saved = useRef(0);
  useLayoutEffect(() => {
    if (!focused) return undefined;
    const html = document.documentElement;
    html.classList.add('lp-doc');
    if (saved.current > 0) window.scrollTo({ top: saved.current, behavior: 'instant' }); // no animated slide on the way back
    return () => {
      saved.current = scrollMemo.y ?? window.scrollY;
      scrollMemo.y = null;
      html.classList.remove('lp-doc');
    };
  }, [focused]);
}

function SignOutNotice({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="lp-notice" role="status" data-testid="signout-notice">
      <Icon name="info" size={18} />
      <span>{message}</span>
      <button type="button" className="lp-iconbtn lp-notice__close" onClick={onDismiss} aria-label="Dismiss notice">
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export default function LandingPage() {
  const { ready, href } = useRootRedirect();
  const focused = useIsFocused();
  const [noticeText] = useState(() => signOutNoticeMessage(useUiStore.getState().signOutNotice));
  const [noticeOpen, setNoticeOpen] = useState(true);
  const [downloadOpen, setDownloadOpen] = useState(false);

  useEffect(() => {
    useUiStore.getState().clearSignOutNotice();
  }, []);

  useDocumentScroll(focused && ready && !href);

  // deep link `/#faq` -> scroll to that section once the page has laid out
  useEffect(() => {
    if (!ready || href) return undefined;
    const id = window.location.hash.replace('#', '') as SectionId;
    if (!id || !navItems.some((n) => n.id === id)) return undefined;
    const t = window.setTimeout(() => scrollToSection(id), 150);
    return () => window.clearTimeout(t);
  }, [ready, href]);

  if (!ready) return null;
  if (href) return <Redirect href={href as Href} />;

  const og = absoluteAsset('/landing/og-image.png');
  return (
    <div className="lp" data-lp-root data-testid="landing-page">
      <Head>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <meta name="theme-color" content="#0A0A0A" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={brand.name} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={og} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={TITLE} />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content={og} />
        <link rel="apple-touch-icon" href="/landing/logo-192.png" />
      </Head>

      <a
        href="#main"
        className="lp-skip"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('main');
          main?.scrollIntoView();
          main?.focus({ preventScroll: true });
        }}
      >
        {navCopy.skipToContent}
      </a>

      <div className="lp-page">
        <Nav onDownload={() => setDownloadOpen(true)} />
        {noticeText && noticeOpen ? <SignOutNotice message={noticeText} onDismiss={() => setNoticeOpen(false)} /> : null}
        <main id="main" tabIndex={-1} className="lp-main">
          <Hero />
          <Showcase />
          <HowItWorks />
          <Roles />
          <Benefits />
          <Security />
          <Referral />
          <Faq />
          <FinalCta />
        </main>
        <Footer />
      </div>

      <DownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />
    </div>
  );
}
