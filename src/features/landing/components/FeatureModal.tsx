/**
 * "Learn more" dialog of a showcase feature: longer description, 4-5 bullets, the screen (or graphic card), compact store
 * buttons and a Close button. Built on the shared Modal (focus trap, Esc, backdrop, scroll lock, focus return).
 */
import React from 'react';

import type { ShowcaseFeature } from '../contentHero';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { FeatureScreen } from './FeatureScreen';
import { StoreButtons, TrialNote } from './StoreButtons';

export const featureModalCopy = {
  close: 'Close',
  closeAria: 'Close dialog',
  getTheApp: 'Get the app',
};

export interface FeatureModalProps {
  feature: ShowcaseFeature;
  open: boolean;
  onClose: () => void;
}

export function FeatureModal({ feature, open, onClose }: FeatureModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={feature.name} size="lg" closeLabel={featureModalCopy.closeAria} testId="feature-modal" className="lp-fmodal">
      <div className="lp-fmodal__grid">
        <div className="lp-fmodal__text">
          <p className="lp-fmodal__headline">{feature.headline}</p>
          <p className="lp-modal__text">{feature.detail}</p>
          <ul className="lp-checks" aria-label={`${feature.name} highlights`}>
            {feature.modalBullets.map((b) => (
              <li key={b}>
                <span className="lp-checks__icon">
                  <Icon name="check" size={14} strokeWidth={2.5} />
                </span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="lp-fmodal__visual">
          <FeatureScreen feature={feature} width={190} />
        </div>
      </div>
      <div className="lp-fmodal__foot">
        <div className="lp-fmodal__stores">
          <StoreButtons variant="compact" testIdPrefix="feature-modal" />
          <TrialNote />
        </div>
        <button type="button" className="lp-btn lp-btn--secondary lp-btn--sm lp-fmodal__done" onClick={onClose} data-testid="feature-modal-done">
          {featureModalCopy.close}
        </button>
      </div>
    </Modal>
  );
}
