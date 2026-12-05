/**
 * Eyebrow + h2 + sub-line, revealed on scroll. Give `id` to link the section's aria-labelledby to the heading:
 *
 *   <section id="security" aria-labelledby="security-title">
 *     <SectionHeading id="security-title" eyebrow="Security" title="Built to be trusted" sub="…" align="center" />
 *
 * `as` lets H / S pick the heading level (default h2; the page has exactly one h1, in the hero).
 */
import React from 'react';

import { Reveal } from './Reveal';

export interface SectionHeadingProps {
  id?: string;
  eyebrow?: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  align?: 'start' | 'center';
  as?: 'h2' | 'h3';
  className?: string;
}

export function SectionHeading({ id, eyebrow, title, sub, align = 'center', as = 'h2', className }: SectionHeadingProps) {
  const Tag = as;
  return (
    <Reveal className={`lp-heading lp-heading--${align}${className ? ` ${className}` : ''}`}>
      {eyebrow ? <p className="lp-eyebrow">{eyebrow}</p> : null}
      <Tag id={id} className="lp-h2">
        {title}
      </Tag>
      {sub ? <p className="lp-lead">{sub}</p> : null}
    </Reveal>
  );
}
