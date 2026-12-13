import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * Types its lines out one character at a time, then leaves a blinking caret
 * after the last character. The full text is laid out invisibly underneath, so
 * the page doesn't shift while it types; screen readers get the whole line at once.
 */
export const TypedHeadline: React.FC<{ lines: string[]; startDelay?: number; charMs?: number }> = ({
  lines,
  startDelay = 450,
  charMs = 55,
}) => {
  const reduceMotion = useReducedMotion();
  const total = lines.reduce((n, l) => n + l.length, 0);
  const [shown, setShown] = useState(reduceMotion ? total : 0);

  useEffect(() => {
    if (reduceMotion) {
      setShown(total);
      return;
    }
    setShown(0);
    let timer: number;
    const step = (n: number) => {
      setShown(n);
      if (n < total) timer = window.setTimeout(() => step(n + 1), charMs);
    };
    timer = window.setTimeout(() => step(1), startDelay);
    return () => window.clearTimeout(timer);
  }, [reduceMotion, total, startDelay, charMs]);

  // Split the typed count across the lines
  let left = shown;
  const typed = lines.map(line => {
    const part = line.slice(0, Math.max(0, left));
    left -= line.length;
    return part;
  });
  // The caret sits on the line being typed (the last line once done)
  const caretLine = Math.max(0, typed.findIndex((t, i) => t.length < lines[i].length));
  const caretAt = shown >= total ? lines.length - 1 : caretLine;

  return (
    <span className="relative inline-grid">
      <span className="sr-only">{lines.join(' ')}</span>
      {/* Full text, invisible, to hold the final size */}
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        {lines.map((line, i) => (
          <React.Fragment key={i}>
            {i > 0 && <br />}
            {line}
          </React.Fragment>
        ))}
        <span className="type-caret" />
      </span>
      <span aria-hidden="true" className="col-start-1 row-start-1">
        {typed.map((part, i) => (
          <React.Fragment key={i}>
            {i > 0 && <br />}
            {part}
            {i === caretAt && <span className={`type-caret ${shown >= total ? 'type-caret-blink' : ''}`} />}
          </React.Fragment>
        ))}
      </span>
    </span>
  );
};
