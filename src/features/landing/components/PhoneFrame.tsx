/**
 * CSS device frame around a real app screenshot (the captures have no status bar, so the frame draws a small camera
 * dot instead of a notch that would cover the header).
 *
 *   <PhoneFrame src="/landing/phone-dashboard.webp" alt="Dashboard…" width={280} tilt={-6} shadow="glow" />
 *
 * `width` is the CSS pixel width (default 280); the height follows the screen ratio. For responsive sizing leave `width`
 * out and size the wrapper in CSS: `.my-phone { --lp-phone-w: clamp(200px, 30vw, 300px); }`.
 * Props: `tilt` (deg, rotateZ), `rotateY` (deg, 3D turn), `shadow` ('none' | 'soft' | 'glow'), `priority` (eager +
 * fetchpriority=high, for the hero), `screenWidth/screenHeight` (intrinsic size of the file, reserves space).
 */
import React from 'react';

export interface PhoneFrameProps {
  src: string;
  /** Describe the screen for screen-reader users, e.g. "Clockyn dashboard showing today's staff overview". */
  alt: string;
  width?: number;
  tilt?: number;
  rotateY?: number;
  shadow?: 'none' | 'soft' | 'glow';
  priority?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  className?: string;
  style?: React.CSSProperties;
}

export function PhoneFrame({ src, alt, width, tilt = 0, rotateY = 0, shadow = 'soft', priority, screenWidth = 640, screenHeight = 1385, className, style }: PhoneFrameProps) {
  const vars: Record<string, string> = {};
  if (width) vars['--lp-phone-w'] = `${width}px`;
  if (tilt || rotateY) vars['--lp-phone-transform'] = `perspective(1400px) rotateY(${rotateY}deg) rotateZ(${tilt}deg)`;
  return (
    <div className={`lp-phone lp-phone--${shadow}${className ? ` ${className}` : ''}`} style={{ ...vars, ...style } as React.CSSProperties}>
      <span className="lp-phone__btn lp-phone__btn--a" aria-hidden="true" />
      <span className="lp-phone__btn lp-phone__btn--b" aria-hidden="true" />
      <div className="lp-phone__screen">
        <img
          src={src}
          alt={alt}
          width={screenWidth}
          height={screenHeight}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          {...(priority ? { fetchPriority: 'high' as const } : {})}
          draggable={false}
        />
      </div>
      <span className="lp-phone__cam" aria-hidden="true" />
      <span className="lp-phone__glare" aria-hidden="true" />
    </div>
  );
}
