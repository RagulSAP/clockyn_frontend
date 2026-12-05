/**
 * The "screen" of a showcase feature: the real app capture, or a clean graphic card when no honest capture exists
 * (Leads, Expenses) or the capture shows a discount percentage (Refer & Earn). Used by the Feature modal; the showcase
 * stage stacks the same pieces itself so it can cross-fade inside ONE phone frame.
 */
import React from 'react';

import type { ShowcaseFeature } from '../contentHero';
import { Icon } from './Icon';
import { PhoneFrame } from './PhoneFrame';

/** Graphic card that fills a phone screen (dark, mint-tinted, no invented data). */
export function GraphicScreen({ feature }: { feature: ShowcaseFeature }) {
  const g = feature.graphic;
  if (!g) return null;
  return (
    <div className="lp-gfx">
      <span className="lp-gfx__glow" aria-hidden="true" />
      <span className="lp-tile-icon lp-gfx__tile">
        <Icon name={feature.icon} size={34} strokeWidth={1.5} />
      </span>
      <p className="lp-gfx__kicker">{g.kicker}</p>
      <p className="lp-gfx__name">{feature.name}</p>
      <ul className="lp-gfx__lines">
        {g.lines.map((line) => (
          <li key={line}>
            <span className="lp-gfx__tick">
              <Icon name="check" size={13} strokeWidth={2.6} />
            </span>
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FeatureScreen({ feature, width = 240 }: { feature: ShowcaseFeature; width?: number }) {
  if (!feature.graphic) {
    return <PhoneFrame src={feature.screen.src} alt={feature.screen.alt} width={width} shadow="soft" screenWidth={feature.screen.width} screenHeight={feature.screen.height} />;
  }
  return (
    <div className="lp-phone lp-phone--soft" style={{ '--lp-phone-w': `${width}px` } as React.CSSProperties} role="img" aria-label={`${feature.name}: ${feature.graphic.lines.join(', ')}`}>
      <span className="lp-phone__btn lp-phone__btn--a" aria-hidden="true" />
      <span className="lp-phone__btn lp-phone__btn--b" aria-hidden="true" />
      <div className="lp-phone__screen lp-phone__screen--gfx">
        <GraphicScreen feature={feature} />
      </div>
      <span className="lp-phone__cam" aria-hidden="true" />
      <span className="lp-phone__glare" aria-hidden="true" />
    </div>
  );
}
