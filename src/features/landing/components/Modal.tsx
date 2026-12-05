/**
 * Accessible modal dialog shared by every landing modal (download, feature details, contact, mobile menu).
 *
 *   <Modal open={open} onClose={() => setOpen(false)} title="Get the Clockyn app" size="md">…content…</Modal>
 *
 * - role="dialog" aria-modal="true" aria-labelledby (visible <h2>; `hideTitle` makes it screen-reader-only)
 * - Esc and backdrop click close; a focus trap keeps Tab inside; focus returns to the opener on close
 * - page scroll is locked (class `lp-locked` on <html>) and the page (`.lp-page`) is made `inert` while open
 * - enter / exit animation (skipped for reduced motion); on phones the panel is a bottom sheet (see base.css)
 * - `variant="menu"` is the full-width top sheet used by the mobile nav menu
 * It renders through a portal into `[data-lp-root]` so it sits OUTSIDE the inert `.lp-page`.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from './Icon';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Keep the title for screen readers only. */
  hideTitle?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'dialog' | 'menu';
  /** Element to focus first (default: first focusable that is not the close button). */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  closeLabel?: string;
  className?: string;
  testId?: string;
  children?: React.ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const EXIT_MS = 200;

let lockCount = 0;
/** Reference-counted scroll lock + inert page, so stacked modals unlock correctly. */
function lockPage(): () => void {
  lockCount += 1;
  document.documentElement.classList.add('lp-locked');
  document.querySelector('.lp-page')?.setAttribute('inert', '');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount -= 1;
    if (lockCount <= 0) {
      lockCount = 0;
      document.documentElement.classList.remove('lp-locked');
      document.querySelector('.lp-page')?.removeAttribute('inert');
    }
  };
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

export function Modal({ open, onClose, title, hideTitle, size = 'md', variant = 'dialog', initialFocusRef, closeLabel = 'Close', className, testId, children }: ModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openedAt = useRef(0);
  const [mounted, setMounted] = useState(open);
  // mount on open (state adjusted during render), stay mounted for the exit animation, then unmount
  if (open && !mounted) setMounted(true);
  const closing = !open && mounted;
  useEffect(() => {
    if (open || !mounted) return undefined;
    const t = window.setTimeout(() => setMounted(false), reducedMotion() ? 0 : EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  // lock + focus management while open
  useEffect(() => {
    if (!open || !mounted) return undefined;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openedAt.current = Date.now();
    const unlock = lockPage();
    const panel = panelRef.current;
    const raf = window.requestAnimationFrame(() => {
      if (!panel) return;
      const target = initialFocusRef?.current ?? focusables(panel).find((el) => !el.hasAttribute('data-lp-close')) ?? focusables(panel)[0] ?? panel;
      target.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(raf);
      unlock(); // un-inert BEFORE returning focus to the opener
      const opener = openerRef.current;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, mounted, initialFocusRef]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = focusables(panel);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  if (!mounted || typeof document === 'undefined') return null;
  const host = document.querySelector('[data-lp-root]') ?? document.body;

  return createPortal(
    <div className="lp-modal-root" data-state={closing ? 'closing' : 'open'} data-variant={variant} onKeyDown={onKeyDown}>
      <div
        className="lp-modal-backdrop"
        onClick={() => {
          // the second click of a double-click on the opener lands on the backdrop: it must not close the dialog it just opened
          if (Date.now() - openedAt.current > 350) onClose();
        }}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        className={`lp-modal lp-modal--${size}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
      >
        <span className="lp-modal__grab" aria-hidden="true" />
        <div className="lp-modal__head">
          <h2 id={titleId} className={hideTitle ? 'lp-sr-only' : 'lp-modal__title'}>
            {title}
          </h2>
          <button type="button" className="lp-iconbtn lp-modal__close" onClick={onClose} aria-label={closeLabel} data-lp-close data-testid={testId ? `${testId}-close` : undefined}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="lp-modal__body">{children}</div>
      </div>
    </div>,
    host,
  );
}
