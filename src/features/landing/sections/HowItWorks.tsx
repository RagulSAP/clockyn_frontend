/** HOW IT WORKS: four numbered steps joined by a line (horizontal on desktop, a vertical timeline on phones). Anchor id: `how-it-works`. */
import React from 'react';

import { Icon } from '../components/Icon';
import { NoBreak } from '../components/NoBreak';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { howItWorksCopy } from '../contentSections';
import '../styles/sections.css';

export function HowItWorks() {
  const { steps } = howItWorksCopy;
  return (
    <section id="how-it-works" className="lp-section lp-hiw" aria-labelledby="how-it-works-title" data-testid="section-how-it-works">
      <div className="lp-container">
        <SectionHeading id="how-it-works-title" eyebrow={howItWorksCopy.eyebrow} title={howItWorksCopy.title} sub={howItWorksCopy.sub} />
        <ol className="lp-steps" data-testid="how-it-works-steps">
          {steps.map((step, i) => (
            <Reveal as="li" key={step.title} className="lp-step" delay={i * 140} data-testid={`step-${i + 1}`}>
              <span className="lp-step__line" aria-hidden="true" />
              <span className="lp-step__node" aria-hidden="true">
                <Icon name={step.icon} size={24} />
              </span>
              <div className="lp-step__body">
                <p className="lp-step__num">Step {i + 1}</p>
                <h3 className="lp-step__title">{step.title}</h3>
                <p className="lp-body">
                  <NoBreak text={step.text} />
                </p>
              </div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
