import { useMemo } from 'react';
import { inkPaths, toSvgPath } from '../../core/shapes';
import type { SavedSignature } from './types';

/**
 * Draws a saved signature at a given display size using the same path code as the page overlay
 * (ink -> inkPaths, typed -> svg path, upload -> image), so what you pick is what is placed.
 */
export function SignatureThumb({
  sig,
  height,
  className = '',
}: {
  sig: Pick<SavedSignature, 'ink' | 'svgPath' | 'dataUrl' | 'width' | 'height' | 'color'>;
  height: number;
  className?: string;
}) {
  const w = Math.max(1, sig.width);
  const h = Math.max(1, sig.height);
  const ink = useMemo(
    () => (sig.ink ? inkPaths(sig.ink, 2.5, 'pen', w / 2, h / 2).map((c) => toSvgPath(c)) : null),
    [sig.ink, w, h],
  );
  const style = { height, width: (height * w) / h };
  if (ink) {
    return (
      <svg viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} style={style} className={className} aria-hidden="true">
        {ink.map((d, i) => (
          <path key={i} d={d} fill={sig.color} />
        ))}
      </svg>
    );
  }
  if (sig.svgPath) {
    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={style} className={className} aria-hidden="true">
        <path d={sig.svgPath} fill={sig.color} />
      </svg>
    );
  }
  return <img src={sig.dataUrl} alt="" style={style} className={className} draggable={false} />;
}
