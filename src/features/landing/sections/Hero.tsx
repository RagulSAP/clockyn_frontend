/**
 * HERO (id="top"): the one <h1>, sub-line, store buttons + free-trial chip, "See how it works" link, three overlapping real
 * phone screens with floating glass cards, and the "at a glance" strip underneath.
 *
 * Parallax: a pointer-driven nudge of the phone / card layers (transform only, fine pointers only, off for
 * `prefers-reduced-motion`). The stage sizes itself with container-query units (`cqw`), so the phones scale as one
 * composition from 320px to desktop.
 */
import React, { useEffect, useRef } from 'react';

import { glanceChips, glanceTitle, heroContent, heroFloatCards, heroPhones } from '../contentHero';
import { useLandingNav, prefersReducedMotion } from '../useLandingNav';
import { Icon } from '../components/Icon';
import { NoBreak } from '../components/NoBreak';
import { PhoneFrame } from '../components/PhoneFrame';
import { Reveal } from '../components/Reveal';
import { StoreButtons } from '../components/StoreButtons';
import '../styles/hero.css';

/** Writes -1..1 pointer offsets into `--lp-px / --lp-py` on the stage (consumed by the layers in hero.css). */
function useStageParallax(ref: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined;
    let raf = 0;
    let nx = 0;
    let ny = 0;
    const apply = () => {
      raf = 0;
      el.style.setProperty('--lp-px', nx.toFixed(3));
      el.style.setProperty('--lp-py', ny.toFixed(3));
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      schedule();
    };
    const onLeave = () => {
      nx = 0;
      ny = 0;
      schedule();
    };
    const host = el.closest('.lp-hero') ?? el;
    host.addEventListener('pointermove', onMove as EventListener, { passive: true });
    host.addEventListener('pointerleave', onLeave);
    return () => {
      host.removeEventListener('pointermove', onMove as EventListener);
      host.removeEventListener('pointerleave', onLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [ref]);
}

function HeroVisual() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  useStageParallax(stageRef);
  return (
    <div className="lp-hero__stage" ref={stageRef} role="group" aria-label={heroContent.visualLabel} data-testid="hero-visual">
      <span className="lp-hero__halo" aria-hidden="true" />
      <div className="lp-hero__layer lp-hero__layer--left" data-depth="1">
        <PhoneFrame src={heroPhones.left.src} alt={heroPhones.left.alt} tilt={-5} rotateY={16} shadow="soft" priority className="lp-hero__phone lp-hero__phone--side" />
      </div>
      <div className="lp-hero__layer lp-hero__layer--right" data-depth="1">
        <PhoneFrame src={heroPhones.right.src} alt={heroPhones.right.alt} tilt={5} rotateY={-16} shadow="soft" priority className="lp-hero__phone lp-hero__phone--side" />
      </div>
      <div className="lp-hero__layer lp-hero__layer--centre" data-depth="2">
        <PhoneFrame src={heroPhones.centre.src} alt={heroPhones.centre.alt} shadow="glow" priority className="lp-hero__phone lp-hero__phone--main" />
      </div>
      {heroFloatCards.map((card, i) => (
        <div key={card.title} className={`lp-hero__layer lp-hero__layer--card lp-hero__layer--card${i + 1}`} data-depth="3">
          <div className="lp-hero__card lp-card lp-card--glass lp-float" style={{ '--lp-float-delay': `${i * -1.7}s` } as React.CSSProperties}>
            <span className="lp-hero__cardicon">
              <Icon name={card.icon} size={18} />
            </span>
            <span className="lp-hero__cardtext">
              <span className="lp-hero__cardtitle">{card.title}</span>
              <span className="lp-hero__cardsub">{card.text}</span>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Hero() {
  const { onAnchor } = useLandingNav();
  return (
    <section id="top" className="lp-hero lp-aurora" aria-labelledby="hero-title" data-testid="hero">
      <div className="lp-hero__bg lp-gridbg" aria-hidden="true" />
      <div className="lp-container lp-hero__grid">
        <div className="lp-hero__copy">
          <Reveal className="lp-hero__chipwrap">
            <p className="lp-chip lp-chip--mint" data-testid="hero-trial-chip">
              <span className="lp-chip__dot" aria-hidden="true" />
              <NoBreak text={heroContent.trialChip} />
            </p>
          </Reveal>
          <Reveal delay={80}>
            <h1 id="hero-title" className="lp-h1 lp-hero__title">
              {heroContent.headlineLead} <span className="lp-grad lp-hero__accent">{heroContent.headlineAccent}</span>
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="lp-lead lp-hero__sub">{heroContent.sub}</p>
          </Reveal>
          <Reveal delay={240} className="lp-hero__actions">
            <StoreButtons testIdPrefix="hero" showTrialNote />
            <a href={`#${heroContent.secondaryCtaTarget}`} className="lp-btn lp-btn--ghost lp-hero__more" data-testid="hero-how-it-works" onClick={onAnchor(heroContent.secondaryCtaTarget)}>
              {heroContent.secondaryCta}
              <Icon name="arrow-right" size={18} />
            </a>
          </Reveal>
        </div>
        <Reveal variant="fade" delay={120} className="lp-hero__visual">
          <HeroVisual />
        </Reveal>
      </div>

      <div className="lp-container">
        <Reveal as="ul" className="lp-glance" aria-label={glanceTitle} data-testid="glance">
          {glanceChips.map((chip) => (
            <li key={chip.label} className="lp-glance__item">
              <span className="lp-tile-icon lp-glance__icon">
                <Icon name={chip.icon} size={20} />
              </span>
              <span className="lp-glance__text">
                <strong className="lp-glance__label">{chip.label}</strong>
                <span className="lp-glance__sub">{chip.text}</span>
              </span>
            </li>
          ))}
        </Reveal>
      </div>
    </section>
  );
}
