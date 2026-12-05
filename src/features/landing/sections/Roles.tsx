/** WHO IT'S FOR: three role cards (Owners & HR, Managers, Staff). Anchor id: `who-its-for`. */
import React from 'react';

import { Icon } from '../components/Icon';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { StoreButtons } from '../components/StoreButtons';
import { rolesCopy } from '../contentSections';
import '../styles/sections.css';

const ACCENT: Record<string, 'mint' | 'sky' | 'amber'> = { owners: 'mint', managers: 'sky', staff: 'amber' };

export function Roles() {
  return (
    <section id="who-its-for" className="lp-section lp-section--alt lp-roles" aria-labelledby="who-its-for-title" data-testid="section-who-its-for">
      <div className="lp-container">
        <SectionHeading id="who-its-for-title" eyebrow={rolesCopy.eyebrow} title={rolesCopy.title} sub={rolesCopy.sub} />
        <div className="lp-grid-3 lp-roles__grid">
          {rolesCopy.roles.map((role, i) => (
            <Reveal key={role.id} delay={i * 120} className="lp-role-wrap">
              <article className="lp-role" data-accent={ACCENT[role.id] ?? 'mint'} data-testid={`role-${role.id}`}>
                <div className="lp-role__top">
                  <span className="lp-role__icon">
                    <Icon name={role.icon} size={26} />
                  </span>
                  <span className="lp-role__where">{role.where}</span>
                </div>
                <h3 className="lp-role__title">{role.title}</h3>
                <p className="lp-role__tagline">{role.tagline}</p>
                <ul className="lp-role__list">
                  {role.points.map((p) => (
                    <li key={p}>
                      <Icon name="check" size={18} strokeWidth={2.4} />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
                <div className="lp-role__foot">
                  <p className="lp-role__note">{rolesCopy.notes[role.id]}</p>
                  {role.id === 'staff' ? <StoreButtons variant="compact" testIdPrefix="roles" /> : null}
                </div>
              </article>
            </Reveal>
          ))}
        </div>
        <p className="lp-roles__web">
          <Icon name="monitor" size={18} />
          <span>{rolesCopy.webNote}</span>
        </p>
      </div>
    </section>
  );
}
