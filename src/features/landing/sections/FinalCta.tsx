/** FINAL CTA: the big "Start your 1-month free trial" card. Anchor id: `download`. */
import React from 'react';

import { Reveal } from '../components/Reveal';
import { StoreButtons } from '../components/StoreButtons';
import { finalCtaCopy } from '../contentSections';
import { useLandingNav } from '../useLandingNav';
import '../styles/sections.css';

export function FinalCta() {
  const { adminLoginHref, onAdminLogin } = useLandingNav();
  // keep "1-month" on one line (a break after the hyphen reads badly)
  const [before, after] = finalCtaCopy.title.split('1-month');
  return (
    <section id="download" className="lp-section lp-final" aria-labelledby="download-title" data-testid="section-download">
      <div className="lp-container">
        <Reveal variant="scale" className="lp-final__card">
          <div className="lp-final__glow" aria-hidden="true" />
          <p className="lp-eyebrow">{finalCtaCopy.eyebrow}</p>
          <h2 id="download-title" className="lp-h2 lp-final__title">
            {before}
            <span className="lp-nowrap">1-month</span>
            {after}
          </h2>
          <p className="lp-lead lp-final__text">{finalCtaCopy.text}</p>
          <StoreButtons align="center" testIdPrefix="final" showTrialNote />
          <p className="lp-final__admin">
            {finalCtaCopy.adminLead}{' '}
            <a href={adminLoginHref} onClick={onAdminLogin} className="lp-link" data-testid="final-admin-login">
              {finalCtaCopy.adminLink}
            </a>{' '}
            {finalCtaCopy.adminTail}
          </p>
        </Reveal>
      </div>
    </section>
  );
}
