/**
 * Google Play / App Store buttons, built in CSS + SVG (no official badge artwork).
 *
 *   <StoreButtons />                                   both, large, in a row
 *   <StoreButtons variant="compact" align="center" />
 *   <StoreButtons testIdPrefix="hero" />               data-testid="hero-store-android" / "hero-store-ios"
 *   <StoreButtons showTrialNote />                     adds "Free 1-month trial for every new company."
 *
 * With a configured http(s) URL (see links.ts `storeLinks()`) a button is `<a target="_blank" rel="noopener noreferrer">`.
 * Without one it is a visibly disabled "Coming soon" `<button aria-disabled="true">` that does nothing, so the page never
 * ships a dead link. `links` can be injected (tests / stories); by default they come from the build-time env.
 */
import React, { useMemo } from 'react';

import { storeCopy } from '../content';
import { externalLinkProps, storeLinks, type StoreLinks } from '../links';
import { AppleGlyph, PlayGlyph } from './Icon';
import { NoBreak } from './NoBreak';

export type StoreKind = 'android' | 'ios';

export interface StoreButtonProps {
  store: StoreKind;
  url: string | null;
  variant?: 'large' | 'compact';
  /** `dark` pill for dark surfaces (default), `light` pill for light surfaces. */
  theme?: 'dark' | 'light';
  testId?: string;
}

export function StoreButton({ store, url, variant = 'large', theme = 'dark', testId }: StoreButtonProps) {
  const copy = storeCopy[store];
  const glyph = store === 'android' ? <PlayGlyph size={variant === 'compact' ? 22 : 28} /> : <AppleGlyph size={variant === 'compact' ? 22 : 28} />;
  const cls = `lp-store lp-store--${variant} lp-store--${theme}${url ? '' : ' lp-store--soon'}`;
  const body = (
    <>
      <span className="lp-store__glyph">{glyph}</span>
      <span className="lp-store__text">
        <span className="lp-store__small">{url ? copy.small : storeCopy.soonSmall}</span>
        <span className="lp-store__name">{copy.name}</span>
      </span>
    </>
  );
  if (url) {
    return (
      <a className={cls} href={url} {...externalLinkProps()} aria-label={copy.aria} data-testid={testId} data-store={store}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" className={cls} aria-disabled="true" aria-label={storeCopy.soonAria(copy.name)} title="Coming soon" data-testid={testId} data-store={store} onClick={(e) => e.preventDefault()}>
      {body}
    </button>
  );
}

export interface StoreButtonsProps {
  variant?: 'large' | 'compact';
  theme?: 'dark' | 'light';
  align?: 'start' | 'center';
  /** Stack the buttons vertically (otherwise they wrap in a row). */
  stack?: boolean;
  /** Prefix for the data-testids: `<prefix>-store-android`. Default: just `store-android`. */
  testIdPrefix?: string;
  showTrialNote?: boolean;
  links?: StoreLinks;
  className?: string;
}

export function StoreButtons({ variant = 'large', theme = 'dark', align = 'start', stack, testIdPrefix, showTrialNote, links, className }: StoreButtonsProps) {
  const resolved = useMemo(() => links ?? storeLinks(), [links]);
  const id = (s: StoreKind) => (testIdPrefix ? `${testIdPrefix}-store-${s}` : `store-${s}`);
  return (
    <div className={`lp-stores lp-stores--${align}${stack ? ' lp-stores--stack' : ''}${className ? ` ${className}` : ''}`}>
      <div className="lp-stores__row">
        <StoreButton store="android" url={resolved.android} variant={variant} theme={theme} testId={id('android')} />
        <StoreButton store="ios" url={resolved.ios} variant={variant} theme={theme} testId={id('ios')} />
      </div>
      {showTrialNote ? <TrialNote /> : null}
    </div>
  );
}

/** "Free 1-month trial for every new company." with a small check. */
export function TrialNote({ className }: { className?: string }) {
  return (
    <p className={`lp-trialnote${className ? ` ${className}` : ''}`}>
      <span className="lp-trialnote__dot" aria-hidden="true" />
      <NoBreak text={storeCopy.trialNote} />
    </p>
  );
}
