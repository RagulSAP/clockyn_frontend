/**
 * "Talk to us": mailto links to the configured support / sales addresses (links.ts validates them). Callers should only
 * offer the opener when `hasContactEmail()` is true; the modal itself also renders nothing useful without an address.
 */
import React from 'react';

import { env } from '@/config/env';

import { contactCopy } from '../contentSections';
import { emailOrNull, salesMailto, supportMailto } from '../links';
import { Icon, type IconName } from './Icon';
import { Modal } from './Modal';

/** True when at least one valid contact address is configured (decides whether "Talk to us" is shown at all). */
export function hasContactEmail(): boolean {
  return supportMailto() !== null || salesMailto() !== null;
}

function ContactRow({ href, icon, label, hint, address, testId }: { href: string; icon: IconName; label: string; hint: string; address: string; testId: string }) {
  return (
    <a href={href} className="lp-contact__row" data-testid={testId}>
      <span className="lp-tile-icon lp-contact__icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="lp-contact__text">
        <span className="lp-contact__label">{label}</span>
        <span className="lp-contact__hint">{hint}</span>
        <span className="lp-contact__addr">{address}</span>
      </span>
      <Icon name="arrow-up-right" size={18} className="lp-contact__go" />
    </a>
  );
}

export function ContactModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const support = supportMailto();
  const sales = salesMailto();
  return (
    <Modal open={open} onClose={onClose} title={contactCopy.title} size="md" testId="contact-modal">
      <p className="lp-modal__text">{contactCopy.text}</p>
      <div className="lp-contact">
        {support ? <ContactRow href={support} icon="headset" label={contactCopy.supportLabel} hint={contactCopy.supportHint} address={emailOrNull(env.supportEmail) ?? ''} testId="contact-support" /> : null}
        {sales ? <ContactRow href={sales} icon="briefcase" label={contactCopy.salesLabel} hint={contactCopy.salesHint} address={emailOrNull(env.salesEmail) ?? ''} testId="contact-sales" /> : null}
      </div>
      <p className="lp-modal__foot">
        <Icon name="clock" size={18} />
        <span>{contactCopy.hours}</span>
      </p>
    </Modal>
  );
}
