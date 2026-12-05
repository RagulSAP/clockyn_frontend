/** FAQ: accessible accordion (one open at a time) + "Talk to us" contact modal when an e-mail is configured. Anchor id: `faq`. */
import React, { useMemo, useState } from 'react';

import { env } from '@/config/env';

import { Accordion, type AccordionItem } from '../components/Accordion';
import { ContactModal, hasContactEmail } from '../components/ContactModal';
import { Icon } from '../components/Icon';
import { NoBreak } from '../components/NoBreak';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { faqCopy } from '../contentSections';
import { DELETE_ACCOUNT_PATH, emailOrNull, externalLinkProps, privacyUrl } from '../links';
import '../styles/sections.css';

export function Faq() {
  const [contactOpen, setContactOpen] = useState(false);
  const canContact = hasContactEmail();
  const supportEmail = emailOrNull(env.supportEmail);

  const items = useMemo<AccordionItem[]>(
    () =>
      faqCopy.faqs.map((f) => ({
        id: f.id,
        title: f.question,
        content: (
          <>
            {f.answer.map((p) => (
              <p key={p}>
                <NoBreak text={p} />
              </p>
            ))}
            {f.supportEmail && supportEmail ? <p>{faqCopy.supportEmailLine(supportEmail)}</p> : null}
            {f.link ? (
              <p>
                <a href={f.link.kind === 'delete' ? DELETE_ACCOUNT_PATH : privacyUrl()} {...externalLinkProps()} className="lp-link" data-testid={`faq-link-${f.id}`}>
                  {f.link.label}
                  <span className="lp-sr-only"> (opens in a new tab)</span>
                </a>
              </p>
            ) : null}
          </>
        ),
      })),
    [supportEmail],
  );

  return (
    <section id="faq" className="lp-section lp-section--alt lp-faq" aria-labelledby="faq-title" data-testid="section-faq">
      <div className="lp-container lp-faq__grid">
        <SectionHeading id="faq-title" eyebrow={faqCopy.eyebrow} title={faqCopy.title} sub={faqCopy.sub} align="start" className="lp-faq__head" />
        <Reveal className="lp-faq__list" delay={80}>
          <Accordion items={items} mode="single" defaultOpen={[faqCopy.faqs[0].id]} headingLevel="h3" testIdPrefix="faq" />
        </Reveal>
        <Reveal className="lp-faq__still" delay={120}>
          <span className="lp-tile-icon">
            <Icon name="message" size={22} />
          </span>
          <p className="lp-faq__still-title">{faqCopy.stillTitle}</p>
          <p className="lp-body">{canContact ? faqCopy.stillText : faqCopy.stillTextNoEmail}</p>
          {canContact ? (
            <button type="button" className="lp-btn lp-btn--secondary" onClick={() => setContactOpen(true)} aria-haspopup="dialog" data-testid="faq-contact">
              {faqCopy.stillCta}
              <Icon name="arrow-right" size={18} />
            </button>
          ) : null}
        </Reveal>
      </div>
      {canContact ? <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} /> : null}
    </section>
  );
}
