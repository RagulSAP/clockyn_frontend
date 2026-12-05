/** BENEFITS: six cards on an off-white band (contrast with the dark sections around it). Anchor id: `benefits`. */
import React from 'react';

import { Icon } from '../components/Icon';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { benefitsCopy } from '../contentSections';
import '../styles/sections.css';

export function Benefits() {
  return (
    <section id="benefits" className="lp-section lp-section--light lp-benefits" aria-labelledby="benefits-title" data-testid="section-benefits">
      <div className="lp-container">
        <SectionHeading id="benefits-title" eyebrow={benefitsCopy.eyebrow} title={benefitsCopy.title} sub={benefitsCopy.sub} />
        <ul className="lp-grid-3 lp-benefits__grid">
          {benefitsCopy.benefits.map((b, i) => (
            <Reveal as="li" key={b.title} delay={(i % 3) * 100} className="lp-benefit-wrap">
              <div className="lp-card lp-card--hover lp-benefit" data-testid={`benefit-${i + 1}`}>
                <span className="lp-tile-icon lp-benefit__icon">
                  <Icon name={b.icon} size={24} />
                </span>
                <h3 className="lp-benefit__title">{b.title}</h3>
                <p className="lp-body">{b.text}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}
