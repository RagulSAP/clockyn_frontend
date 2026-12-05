/**
 * Accessible accordion (WAI-ARIA disclosure pattern). Used by the FAQ.
 *
 *   <Accordion items={[{ id: 'trial', title: 'Is there a free trial?', content: <p>…</p> }]} mode="single" />
 *
 * Each header is a real <button aria-expanded aria-controls>; Up / Down / Home / End move between headers, Enter / Space toggle.
 * `mode="single"` (default) keeps one panel open, `"multiple"` allows several. Panels animate with a CSS grid-rows
 * transition (no JS measuring), so there is no layout jank and reduced-motion users get an instant toggle.
 * Headings: each header sits in an <h3> (override with `headingLevel`), under the section's h2.
 */
import React, { useId, useRef, useState } from 'react';

import { Icon } from './Icon';

export interface AccordionItem {
  id: string;
  title: React.ReactNode;
  content: React.ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  mode?: 'single' | 'multiple';
  /** Item ids open at first render. */
  defaultOpen?: string[];
  headingLevel?: 'h3' | 'h4';
  className?: string;
  testIdPrefix?: string;
}

export function Accordion({ items, mode = 'single', defaultOpen = [], headingLevel = 'h3', className, testIdPrefix = 'faq' }: AccordionProps) {
  const base = useId();
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const Heading = headingLevel;

  const toggle = (id: string) =>
    setOpen((cur) => {
      const isOpen = cur.includes(id);
      if (mode === 'multiple') return isOpen ? cur.filter((x) => x !== id) : [...cur, id];
      return isOpen ? [] : [id];
    });

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1;
    let next = -1;
    if (e.key === 'ArrowDown') next = index === last ? 0 : index + 1;
    else if (e.key === 'ArrowUp') next = index === 0 ? last : index - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next >= 0) {
      e.preventDefault();
      buttons.current[next]?.focus();
    }
  };

  return (
    <div className={`lp-accordion${className ? ` ${className}` : ''}`}>
      {items.map((item, i) => {
        const isOpen = open.includes(item.id);
        const btnId = `${base}-b-${item.id}`;
        const panelId = `${base}-p-${item.id}`;
        return (
          <div key={item.id} className="lp-acc__item" data-open={isOpen ? 'true' : 'false'}>
            <Heading className="lp-acc__heading">
              <button
                ref={(el) => {
                  buttons.current[i] = el;
                }}
                type="button"
                id={btnId}
                className="lp-acc__btn"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(item.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
                data-testid={`${testIdPrefix}-${item.id}`}
              >
                <span>{item.title}</span>
                <Icon name="plus" size={20} className="lp-acc__icon" />
              </button>
            </Heading>
            <div id={panelId} role="region" aria-labelledby={btnId} className="lp-acc__panel" inert={!isOpen}>
              <div className="lp-acc__inner">
                <div className="lp-acc__content">{item.content}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
