/**
 * CSS browser-window frame (traffic lights, address pill) around a wide screenshot.
 *
 *   <BrowserFrame src="/landing/web-dashboard.webp" alt="Admin dashboard in the browser" url="clockyn" />
 *
 * `crop` limits the visible part of a tall capture: 'top' shows the top `ratio` (default 16/10) of the image, 'none' shows it all.
 */
import React from 'react';

export interface BrowserFrameProps {
  src: string;
  alt: string;
  /** Text in the address pill (decorative). */
  url?: string;
  width?: number;
  height?: number;
  /** CSS aspect-ratio of the visible window when cropping (default '16 / 10'). */
  ratio?: string;
  crop?: 'top' | 'none';
  priority?: boolean;
  shadow?: 'none' | 'soft' | 'glow';
  className?: string;
  style?: React.CSSProperties;
}

export function BrowserFrame({ src, alt, url = 'clockyn', width = 1400, height = 1867, ratio = '16 / 10', crop = 'top', priority, shadow = 'soft', className, style }: BrowserFrameProps) {
  return (
    <div className={`lp-browser lp-browser--${shadow}${className ? ` ${className}` : ''}`} style={style}>
      <div className="lp-browser__bar" aria-hidden="true">
        <span className="lp-browser__dots">
          <i />
          <i />
          <i />
        </span>
        <span className="lp-browser__url">{url}</span>
      </div>
      <div className="lp-browser__view" style={crop === 'top' ? { aspectRatio: ratio } : undefined}>
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          className={crop === 'top' ? 'lp-browser__img--crop' : undefined}
          {...(priority ? { fetchPriority: 'high' as const } : {})}
          draggable={false}
        />
      </div>
    </div>
  );
}
