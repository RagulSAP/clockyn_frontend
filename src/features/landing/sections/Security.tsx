/** SECURITY & PRIVACY: calm dark section. Policy link (new tab), "Privacy at a glance" modal, account-deletion steps. Anchor id: `security`. */
import React, { useState } from 'react';

import { Icon } from '../components/Icon';
import { PrivacyModal } from '../components/PrivacyModal';
import { Reveal } from '../components/Reveal';
import { securityCopy } from '../contentSections';
import { DELETE_ACCOUNT_PATH, externalLinkProps, privacyUrl } from '../links';
import '../styles/sections.css';

export function Security() {
  const [glanceOpen, setGlanceOpen] = useState(false);
  return (
    <section id="security" className="lp-section lp-sec lp-aurora" aria-labelledby="security-title" data-testid="section-security">
      <div className="lp-container lp-sec__grid">
        <Reveal className="lp-sec__intro">
          <span className="lp-sec__shield" aria-hidden="true">
            <Icon name="shield" size={34} strokeWidth={1.5} />
          </span>
          <p className="lp-eyebrow">{securityCopy.eyebrow}</p>
          <h2 id="security-title" className="lp-h2">
            {securityCopy.title}
          </h2>
          <p className="lp-lead">{securityCopy.sub}</p>
          <div className="lp-sec__actions">
            <a href={privacyUrl()} {...externalLinkProps()} className="lp-btn lp-btn--primary" data-testid="security-privacy-policy">
              {securityCopy.privacyCta}
              <Icon name="arrow-up-right" size={18} />
              <span className="lp-sr-only"> (opens in a new tab)</span>
            </a>
            <button type="button" className="lp-btn lp-btn--secondary" onClick={() => setGlanceOpen(true)} aria-haspopup="dialog" data-testid="security-glance">
              {securityCopy.glanceCta}
            </button>
          </div>
          <a href={DELETE_ACCOUNT_PATH} {...externalLinkProps()} className="lp-link lp-sec__delete" data-testid="security-delete-account">
            {securityCopy.deleteLink}
            <span className="lp-sr-only"> (opens in a new tab)</span>
          </a>
        </Reveal>

        <ul className="lp-sec__points">
          {securityCopy.points.map((p, i) => (
            <Reveal as="li" key={p.title} delay={(i % 2) * 90} className="lp-sec__point" data-testid={`security-point-${i + 1}`}>
              <span className="lp-tile-icon lp-sec__icon">
                <Icon name={p.icon} size={22} />
              </span>
              <h3 className="lp-sec__title">{p.title}</h3>
              <p className="lp-body">{p.text}</p>
            </Reveal>
          ))}
        </ul>
      </div>
      <PrivacyModal open={glanceOpen} onClose={() => setGlanceOpen(false)} />
    </section>
  );
}
