/** REFER & EARN + FREE TRIAL banner. No percentage and no price anywhere. Anchor id: `refer`. */
import React from 'react';

import { Icon } from '../components/Icon';
import { NoBreak } from '../components/NoBreak';
import { Reveal } from '../components/Reveal';
import { StoreButtons } from '../components/StoreButtons';
import { referralCopy } from '../contentSections';
import { useLandingNav } from '../useLandingNav';
import '../styles/sections.css';

export function Referral() {
  const { onAnchor } = useLandingNav();
  return (
    <section id="refer" className="lp-section lp-refer" aria-labelledby="refer-title" data-testid="section-refer">
      <div className="lp-container">
        <Reveal variant="scale" className="lp-refer__card">
          <div className="lp-refer__glow" aria-hidden="true" />
          <div className="lp-refer__copy">
            <div className="lp-row">
              <span className="lp-chip lp-chip--mint">
                <Icon name="gift" size={16} />
                {referralCopy.eyebrow}
              </span>
              <span className="lp-chip">
                <span className="lp-chip__dot" aria-hidden="true" />
                <NoBreak text="1-month free trial" />
              </span>
            </div>
            <h2 id="refer-title" className="lp-h2 lp-refer__title">
              {referralCopy.title}
            </h2>
            <p className="lp-lead">{referralCopy.text}</p>
            <ul className="lp-refer__list">
              {referralCopy.bullets.map((b) => (
                <li key={b}>
                  <span className="lp-refer__tick" aria-hidden="true">
                    <Icon name="check" size={14} strokeWidth={3} />
                  </span>
                  <span>
                    <NoBreak text={b} />
                  </span>
                </li>
              ))}
            </ul>
            <div className="lp-refer__cta">
              <a href={`#${referralCopy.ctaTarget}`} className="lp-btn lp-btn--primary lp-btn--lg" onClick={onAnchor(referralCopy.ctaTarget)} data-testid="refer-cta">
                {referralCopy.cta}
                <Icon name="arrow-right" size={18} />
              </a>
            </div>
            <StoreButtons variant="compact" testIdPrefix="refer" />
          </div>
          <div className="lp-refer__visual">
            <div className="lp-refer__demo" role="img" aria-label={referralCopy.visual.aria} data-testid="refer-visual">
              <div className="lp-refer__demo-head" aria-hidden="true">
                <span className="lp-tile-icon">
                  <Icon name="gift" size={22} />
                </span>
                <span>{referralCopy.visual.label}</span>
              </div>
              <div className="lp-refer__code" aria-hidden="true">
                {referralCopy.visual.code}
              </div>
              <div className="lp-refer__perks" aria-hidden="true">
                <span>
                  <Icon name="check-circle" size={20} />
                  {referralCopy.visual.you}
                </span>
                <span>
                  <Icon name="check-circle" size={20} />
                  {referralCopy.visual.friend}
                </span>
              </div>
              <p className="lp-refer__demo-foot" aria-hidden="true">
                {referralCopy.visual.foot}
              </p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
