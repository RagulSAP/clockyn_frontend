/**
 * `<NoBreak text="Every company starts with a 1-month free trial" />` renders the text unchanged but keeps "1-month" on one
 * line (a browser may otherwise wrap after the hyphen and strand "1-" at the end of a line). The characters stay a plain
 * ASCII hyphen, so copy / paste, search and screen readers see exactly the same words.
 * Everything is wrapped in ONE span so a flex parent (chips, the trial note) treats the sentence as a single item.
 */
import React from 'react';

const PATTERN = /(1-month)/;

export function NoBreak({ text }: { text: string }) {
  const parts = text.split(PATTERN);
  if (parts.length === 1) return <>{text}</>;
  return (
    <span>
      {parts.map((part, i) =>
        part === '1-month' ? (
          <span key={i} className="lp-nowrap">
            {part}
          </span>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </span>
  );
}
