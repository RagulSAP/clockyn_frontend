/**
 * FEATURES SHOWCASE (id="features"): nine features as ARIA tabs around ONE phone that cross-fades to the selected screen,
 * a "Learn more" dialog per feature, and the "Also on the web, for admins" band.
 *
 * - Tabs follow the WAI-ARIA tabs pattern: roving tabindex, arrow keys / Home / End (automatic activation), aria-selected,
 *   aria-controls -> one role="tabpanel" per feature (inactive ones are `hidden`). Nothing auto-advances.
 * - Desktop: tab grid + panel on the left, sticky phone on the right. Phones: scroll-snap chip row, phone above the text.
 * - Reduced motion: the cross-fade / panel animation are switched off (see showcase.css).
 */
import React, { useCallback, useRef, useState } from 'react';

import { showcaseFeatures, showcaseHeading, webBandContent, webBandViews, type ShowcaseFeature } from '../contentHero';
import { useLandingNav } from '../useLandingNav';
import { BrowserFrame } from '../components/BrowserFrame';
import { FeatureModal } from '../components/FeatureModal';
import { GraphicScreen } from '../components/FeatureScreen';
import { Icon } from '../components/Icon';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import '../styles/showcase.css';

const tabId = (f: ShowcaseFeature) => `lp-tab-${f.id}`;
const panelId = (f: ShowcaseFeature) => `lp-panel-${f.id}`;

/** One phone frame whose screen is a stack of layers; only the selected layer is visible (opacity cross-fade). */
function ShowcasePhone({ selected }: { selected: number }) {
  return (
    <div className="lp-phone lp-phone--glow lp-show__phone" data-testid="showcase-phone">
      <span className="lp-phone__btn lp-phone__btn--a" aria-hidden="true" />
      <span className="lp-phone__btn lp-phone__btn--b" aria-hidden="true" />
      <div className="lp-phone__screen">
        {showcaseFeatures.map((f, i) => (
          <div key={f.id} className="lp-show__layer" data-active={i === selected} data-feature={f.id} aria-hidden={i !== selected}>
            {f.graphic ? (
              <GraphicScreen feature={f} />
            ) : (
              <img src={f.screen.src} alt={f.screen.alt} width={f.screen.width} height={f.screen.height} loading="lazy" decoding="async" draggable={false} />
            )}
          </div>
        ))}
      </div>
      <span className="lp-phone__cam" aria-hidden="true" />
      <span className="lp-phone__glare" aria-hidden="true" />
    </div>
  );
}

function FeatureTabs({ selected, onSelect }: { selected: number; onSelect: (i: number, focus?: boolean) => void }) {
  const listRef = useRef<HTMLDivElement | null>(null);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const last = showcaseFeatures.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = selected >= last ? 0 : selected + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = selected <= 0 ? last : selected - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next < 0) return;
    e.preventDefault();
    onSelect(next, true);
  };

  return (
    <div ref={listRef} className="lp-show__tabs" role="tablist" aria-label={showcaseHeading.tablistLabel} onKeyDown={onKeyDown} data-testid="showcase-tabs">
      {showcaseFeatures.map((f, i) => (
        <button
          key={f.id}
          type="button"
          role="tab"
          id={tabId(f)}
          className="lp-show__tab"
          aria-selected={i === selected}
          aria-controls={panelId(f)}
          tabIndex={i === selected ? 0 : -1}
          data-testid={`feature-tab-${f.id}`}
          onClick={() => onSelect(i)}
        >
          <Icon name={f.icon} size={18} />
          <span>{f.name}</span>
        </button>
      ))}
    </div>
  );
}

function FeaturePanel({ feature, active, onLearnMore }: { feature: ShowcaseFeature; active: boolean; onLearnMore: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <div id={panelId(feature)} role="tabpanel" aria-labelledby={tabId(feature)} hidden={!active} className="lp-show__panel" data-testid={`feature-panel-${feature.id}`}>
      <p className="lp-eyebrow">{feature.eyebrow}</p>
      <h3 className="lp-h3 lp-show__headline">{feature.headline}</h3>
      <p className="lp-lead lp-show__summary">{feature.summary}</p>
      <ul className="lp-checks">
        {feature.bullets.map((b) => (
          <li key={b}>
            <span className="lp-checks__icon">
              <Icon name="check" size={14} strokeWidth={2.5} />
            </span>
            <span>{b}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="lp-btn lp-btn--secondary lp-show__more" onClick={onLearnMore} data-testid={`feature-learn-${feature.id}`}>
        {showcaseHeading.learnMore}
        <span className="lp-sr-only"> about {feature.name}</span>
        <Icon name="arrow-right" size={18} />
      </button>
    </div>
  );
}

function FeatureShowcase() {
  const [selected, setSelected] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const tabsHost = useRef<HTMLDivElement | null>(null);

  const select = useCallback((i: number, focus?: boolean) => {
    setSelected(i);
    const list = tabsHost.current?.querySelector<HTMLElement>('[role="tablist"]');
    const tab = list?.querySelectorAll<HTMLElement>('[role="tab"]')[i];
    if (!list || !tab) return;
    if (focus) tab.focus({ preventScroll: true });
    // keep the chip in view inside the (phone) scroller WITHOUT scrolling the page
    if (list.scrollWidth > list.clientWidth + 1) {
      const left = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
      list.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    }
  }, []);

  const feature = showcaseFeatures[selected];
  return (
    <div className="lp-show" data-testid="showcase">
      <Reveal className="lp-show__tabswrap" delay={60}>
        <div ref={tabsHost} className="lp-show__tabshost">
          <FeatureTabs selected={selected} onSelect={select} />
        </div>
      </Reveal>
      <Reveal variant="scale" className="lp-show__stage" delay={120}>
        <div className="lp-show__halo" aria-hidden="true" />
        <ShowcasePhone selected={selected} />
      </Reveal>
      <Reveal className="lp-show__panels" delay={160}>
        {showcaseFeatures.map((f, i) => (
          <FeaturePanel key={f.id} feature={f} active={i === selected} onLearnMore={() => setModalOpen(true)} />
        ))}
      </Reveal>
      <FeatureModal feature={feature} open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}

function WebBand() {
  const { adminLoginHref, onAdminLogin } = useLandingNav();
  const [view, setView] = useState(0);
  const current = webBandViews[view];
  return (
    <section id="web-admin" className="lp-band" aria-labelledby="web-band-title" data-testid="web-band">
      <div className="lp-container lp-band__grid">
        <Reveal className="lp-band__copy">
          <p className="lp-eyebrow">{webBandContent.eyebrow}</p>
          <h2 id="web-band-title" className="lp-h2 lp-band__title">
            {webBandContent.title}
          </h2>
          <p className="lp-lead">{webBandContent.text}</p>
          <ul className="lp-checks">
            {webBandContent.bullets.map((b) => (
              <li key={b}>
                <span className="lp-checks__icon">
                  <Icon name="check" size={14} strokeWidth={2.5} />
                </span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
          <div className="lp-band__cta">
            <a href={adminLoginHref} className="lp-btn lp-btn--primary lp-btn--lg" onClick={onAdminLogin} data-testid="band-admin-login">
              {webBandContent.cta}
              <Icon name="arrow-right" size={18} />
            </a>
            <p className="lp-small lp-band__note">
              <Icon name="smartphone" size={16} />
              {webBandContent.note}
            </p>
          </div>
        </Reveal>
        <Reveal variant="right" delay={100} className="lp-band__visual">
          <div className="lp-band__glow" aria-hidden="true" />
          <div key={current.id} className="lp-band__browser" data-testid="band-browser">
            <BrowserFrame src={current.screen.src} alt={current.screen.alt} url={webBandContent.url} ratio="16 / 11" shadow="glow" />
          </div>
          <div className="lp-band__views" role="group" aria-label={webBandContent.viewsLabel}>
            {webBandViews.map((v, i) => (
              <button key={v.id} type="button" className="lp-band__view" aria-pressed={i === view} onClick={() => setView(i)} data-testid={`band-view-${v.id}`}>
                {v.label}
              </button>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function Showcase() {
  return (
    <>
      <section id="features" className="lp-section lp-showcase" aria-labelledby="features-title" data-testid="section-features">
        <div className="lp-container">
          <SectionHeading id="features-title" eyebrow={showcaseHeading.eyebrow} title={showcaseHeading.title} sub={showcaseHeading.sub} />
          <FeatureShowcase />
        </div>
      </section>
      <WebBand />
    </>
  );
}
