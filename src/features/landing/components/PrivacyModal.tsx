/**
 * "Privacy at a glance": a plain-language summary of what Clockyn collects and why, derived from privacy_policy.html.
 * Built on the shared Modal. The full policy opens in a new tab (never replaces the page).
 */
import React, { useRef } from 'react';

import { privacyGlance } from '../contentSections';
import { externalLinkProps, privacyUrl } from '../links';
import { Icon } from './Icon';
import { Modal } from './Modal';

export function PrivacyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const introRef = useRef<HTMLParagraphElement | null>(null);
  return (
    <Modal open={open} onClose={onClose} title={privacyGlance.title} size="lg" testId="privacy-modal" initialFocusRef={introRef} className="lp-privmodal">
      <p ref={introRef} tabIndex={-1} className="lp-modal__text lp-privmodal__intro">
        {privacyGlance.intro}
      </p>
      <ul className="lp-privmodal__rows">
        {privacyGlance.rows.map((row) => (
          <li key={row.what} className="lp-privmodal__row">
            <span className="lp-tile-icon lp-privmodal__icon">
              <Icon name={row.icon} size={20} />
            </span>
            <div className="lp-privmodal__text">
              <h3 className="lp-privmodal__what">{row.what}</h3>
              <p className="lp-body">{row.detail}</p>
              <p className="lp-privmodal__why">
                <span>Why: </span>
                {row.why}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p className="lp-modal__text">{privacyGlance.sharing}</p>
      <p className="lp-modal__text">{privacyGlance.rights}</p>
      <div className="lp-privmodal__foot">
        <a href={privacyUrl()} {...externalLinkProps()} className="lp-btn lp-btn--primary" data-testid="privacy-modal-policy">
          {privacyGlance.policyCta}
          <Icon name="arrow-up-right" size={18} />
        </a>
        <button type="button" className="lp-btn lp-btn--ghost" onClick={onClose}>
          {privacyGlance.close}
        </button>
      </div>
    </Modal>
  );
}
