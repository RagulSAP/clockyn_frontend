/**
 * FOOTER: logo + one line, link columns (Product anchors, Legal, Contact), `brand.poweredBy`, (c) year and back-to-top.
 * Legal links open in a new tab; contact e-mails show only when configured, otherwise a line about in-app Live Chat.
 */
import React from 'react';

import { brand } from '@/config/brand';
import { env } from '@/config/env';

import { footerCopy } from '../content';
import { footerSectionCopy } from '../contentSections';
import { Icon, LogoMark } from '../components/Icon';
import { StoreButtons } from '../components/StoreButtons';
import { DELETE_ACCOUNT_PATH, emailOrNull, externalLinkProps, privacyUrl, salesMailto, supportMailto } from '../links';
import { useLandingNav } from '../useLandingNav';
import '../styles/sections.css';

export function Footer() {
  const { adminLoginHref, onAdminLogin, onAnchor } = useLandingNav();
  const support = supportMailto();
  const sales = salesMailto();
  return (
    <footer className="lp-footer" data-testid="landing-footer">
      <div className="lp-container lp-footer__grid">
        <div className="lp-footer__brand">
          <a href="#top" className="lp-nav__brand" onClick={onAnchor('top')} aria-label="Clockyn, back to top">
            <LogoMark size={36} />
            <span className="lp-nav__brandname">{brand.name}</span>
          </a>
          <p className="lp-small lp-footer__blurb">{footerCopy.blurb}</p>
          <StoreButtons variant="compact" testIdPrefix="footer" />
        </div>
        <nav aria-label="Product" className="lp-footer__col">
          <h2 className="lp-footer__title">{footerCopy.productTitle}</h2>
          {footerSectionCopy.productLinks.map((n) => (
            <a key={n.id} href={`#${n.id}`} onClick={onAnchor(n.id as Parameters<typeof onAnchor>[0])} data-testid={`footer-link-${n.id}`}>
              {n.label}
            </a>
          ))}
          <a href={adminLoginHref} onClick={onAdminLogin} data-testid="footer-admin-login">
            {footerCopy.adminLoginLabel}
          </a>
        </nav>
        <nav aria-label="Legal" className="lp-footer__col">
          <h2 className="lp-footer__title">{footerCopy.legalTitle}</h2>
          <a href={privacyUrl()} {...externalLinkProps()} data-testid="footer-privacy">
            {footerCopy.privacyLabel}
            <span className="lp-sr-only">{footerSectionCopy.newTab}</span>
          </a>
          <a href={DELETE_ACCOUNT_PATH} {...externalLinkProps()} data-testid="footer-delete-account">
            {footerCopy.deleteLabel}
            <span className="lp-sr-only">{footerSectionCopy.newTab}</span>
          </a>
        </nav>
        <nav aria-label="Contact" className="lp-footer__col">
          <h2 className="lp-footer__title">{footerCopy.contactTitle}</h2>
          {support ? (
            <a href={support} data-testid="footer-support">
              {emailOrNull(env.supportEmail)}
            </a>
          ) : null}
          {sales ? (
            <a href={sales} data-testid="footer-sales">
              {emailOrNull(env.salesEmail)}
            </a>
          ) : null}
          {!support && !sales ? (
            <p className="lp-small" data-testid="footer-livechat-note">
              {footerSectionCopy.noEmailLine}
            </p>
          ) : null}
        </nav>
      </div>
      <div className="lp-container lp-footer__bar">
        <span>{brand.poweredBy}</span>
        <span>
          &copy; {new Date().getFullYear()} {brand.name}
        </span>
        <a href="#top" className="lp-footer__top" onClick={onAnchor('top')} data-testid="footer-top">
          {footerSectionCopy.backToTop}
          <Icon name="chevron-down" size={16} className="lp-footer__top-icon" />
        </a>
      </div>
    </footer>
  );
}
