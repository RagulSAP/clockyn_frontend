/**
 * Scroll-reveal. ONE shared IntersectionObserver for the whole page (no animation libraries).
 *
 *   <Reveal>…</Reveal>                              fade + rise (default)
 *   <Reveal variant="left" delay={120}>…</Reveal>   variants: up | left | right | scale | fade
 *   <Reveal as="li" className="lp-card">…</Reveal>  render another element
 *
 * Mechanics: the element renders with `.lp-reveal` (hidden); when it enters the viewport the observer adds `.lp-in`
 * once and stops watching it. Only opacity / transform animate (see base.css). With `prefers-reduced-motion` or no
 * IntersectionObserver support the content is shown immediately and nothing animates.
 * `delay` (ms) staggers siblings through the `--lp-delay` custom property.
 */
import React, { useEffect, useRef, useState } from 'react';

export type RevealVariant = 'up' | 'left' | 'right' | 'scale' | 'fade';

type Callback = () => void;

let observer: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, Callback>();

function canObserve(): boolean {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return false;
  return !(typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function getObserver(): IntersectionObserver {
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer?.unobserve(entry.target);
          callbacks.get(entry.target)?.();
          callbacks.delete(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
  }
  return observer;
}

/** Observe `el`; `onVisible` fires once. Returns the cleanup. Exported for sections that need a custom reveal. */
export function observeOnce(el: Element, onVisible: Callback): () => void {
  if (!canObserve()) {
    onVisible();
    return () => undefined;
  }
  callbacks.set(el, onVisible);
  getObserver().observe(el);
  return () => {
    callbacks.delete(el);
    observer?.unobserve(el);
  };
}

export interface RevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: keyof React.JSX.IntrinsicElements;
  variant?: RevealVariant;
  /** Stagger in ms. */
  delay?: number;
  children?: React.ReactNode;
}

export function Reveal({ as = 'div', variant = 'up', delay = 0, className, style, children, ...rest }: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    return observeOnce(el, () => setShown(true));
  }, []);
  const Tag = as as React.ElementType;
  const cls = `lp-reveal${variant === 'up' ? '' : ` lp-reveal--${variant}`}${shown ? ' lp-in' : ''}${className ? ` ${className}` : ''}`;
  return (
    <Tag ref={ref} className={cls} style={delay ? ({ ...style, '--lp-delay': `${delay}ms` } as React.CSSProperties) : style} {...rest}>
      {children}
    </Tag>
  );
}
