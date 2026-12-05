/**
 * Sticky top navigation.
 *
 * Layout (all widths): [menu button (<1100px)] [logo] [anchor links (>=1100px)] ........ [Employee login*] [Download app] [Admin Login]
 * "Admin Login" is the primary button and ALWAYS the rightmost interactive element (top-right corner), also on phones.
 *  - transparent over the hero, solid + blurred after scrolling (`lp-nav--solid`)
 *  - the link of the section in view gets `aria-current="true"` (scroll-spy)
 *  - hamburger opens a Modal sheet with the same links, Download and Admin Login
 *  - data-testid: `portal-admin` (Admin Login anchor, real href), `portal-staff` (only when env.allowWebEmployee),
 *    `nav-download`, `nav-menu`, `menu-admin-login`, `menu-staff-login`, `menu-download`
 */
import React, { useState } from 'react';

import { brand } from '@/config/brand';

import { navCopy, navItems } from '../content';
import { useActiveSection, useLandingNav, useScrolled } from '../useLandingNav';
import { Icon, LogoMark } from './Icon';
import { Modal } from './Modal';

export function Nav({ onDownload }: { onDownload: () => void }) {
  const { adminLoginHref, staffLoginHref, showStaffLogin, onAdminLogin, onStaffLogin, onAnchor } = useLandingNav();
  const scrolled = useScrolled();
  const active = useActiveSection(navItems.map((n) => n.id));
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <header className={`lp-nav${scrolled ? ' lp-nav--solid' : ''}`} data-testid="landing-nav">
      <div className="lp-container lp-nav__inner">
        <button type="button" className="lp-iconbtn lp-nav__burger" aria-label={navCopy.menuOpenAria} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} data-testid="nav-menu">
          <Icon name="menu" size={22} />
        </button>

        <a href="#top" className="lp-nav__brand" aria-label={navCopy.homeAria} onClick={onAnchor('top')}>
          <LogoMark size={34} />
          <span className="lp-nav__brandname">{brand.name}</span>
        </a>

        <nav className="lp-nav__links" aria-label="Page sections">
          {navItems.map((item) => (
            <a key={item.id} href={`#${item.id}`} className="lp-nav__link" aria-current={active === item.id ? 'true' : undefined} onClick={onAnchor(item.id)}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="lp-nav__actions">
          {showStaffLogin ? (
            <a href={staffLoginHref} className="lp-nav__staff" onClick={onStaffLogin} data-testid="portal-staff">
              {navCopy.employeeLoginLabel}
            </a>
          ) : null}
          <button type="button" className="lp-btn lp-btn--secondary lp-btn--sm lp-nav__download" onClick={onDownload} data-testid="nav-download">
            <Icon name="download" size={16} />
            {navCopy.downloadLabel}
          </button>
          <a href={adminLoginHref} className="lp-btn lp-btn--primary lp-btn--sm lp-nav__admin" onClick={onAdminLogin} data-testid="portal-admin">
            {navCopy.adminLoginLabel}
          </a>
        </div>
      </div>

      <Modal open={menuOpen} onClose={closeMenu} title={navCopy.menuTitle} variant="menu" size="sm" closeLabel={navCopy.menuCloseAria} testId="nav-menu-modal">
        <nav className="lp-menu" aria-label="Menu">
          {navItems.map((item) => (
            <a key={item.id} href={`#${item.id}`} className="lp-menu__link" onClick={onAnchor(item.id, closeMenu)}>
              {item.label}
              <Icon name="chevron-right" size={18} />
            </a>
          ))}
        </nav>
        <div className="lp-menu__actions">
          <button
            type="button"
            className="lp-btn lp-btn--secondary lp-btn--block"
            data-testid="menu-download"
            onClick={() => {
              closeMenu();
              window.requestAnimationFrame(() => window.requestAnimationFrame(onDownload));
            }}
          >
            <Icon name="download" size={18} />
            {navCopy.downloadLabel}
          </button>
          {showStaffLogin ? (
            <a
              href={staffLoginHref}
              className="lp-btn lp-btn--ghost lp-btn--block"
              data-testid="menu-staff-login"
              onClick={(e) => {
                closeMenu();
                onStaffLogin(e);
              }}
            >
              {navCopy.employeeLoginLabel}
            </a>
          ) : null}
          <a
            href={adminLoginHref}
            className="lp-btn lp-btn--primary lp-btn--block"
            data-testid="menu-admin-login"
            onClick={(e) => {
              closeMenu();
              onAdminLogin(e);
            }}
          >
            {navCopy.adminLoginLabel}
          </a>
        </div>
      </Modal>
    </header>
  );
}
