import React from 'react';

import { downloadModalCopy } from '../content';
import { hasAnyStore, storeLinks } from '../links';
import { useLandingNav } from '../useLandingNav';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { StoreButtons, TrialNote } from './StoreButtons';

/** "Get the Clockyn app": both store buttons, a short explanation, the free-trial line and an Admin browser sign-in link. */
export function DownloadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { adminLoginHref, onAdminLogin } = useLandingNav();
  const anyStore = hasAnyStore(storeLinks());
  return (
    <Modal open={open} onClose={onClose} title={downloadModalCopy.title} size="md" testId="download-modal">
      <p className="lp-modal__text">{anyStore ? downloadModalCopy.text : downloadModalCopy.textSoon}</p>
      <StoreButtons stack testIdPrefix="download" />
      <TrialNote />
      <p className="lp-modal__foot">
        <Icon name="monitor" size={18} />
        <span>
          {downloadModalCopy.adminLead}{' '}
          <a
            href={adminLoginHref}
            className="lp-link"
            data-testid="download-admin-login"
            onClick={(e) => {
              onClose();
              onAdminLogin(e);
            }}
          >
            {downloadModalCopy.adminLink}
          </a>
        </span>
      </p>
    </Modal>
  );
}
