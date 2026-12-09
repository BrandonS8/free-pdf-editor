import { describe, expect, it } from 'vitest';
import { applyHighlights } from './highlight';
import { findMatches } from './search';

function spans(strs: string[]): HTMLElement[] {
  return strs.map((s) => {
    const el = document.createElement('span');
    el.textContent = s;
    return el;
  });
}

describe('applyHighlights', () => {
  it('wraps matches, marks the current one, and resets on re-run', () => {
    const strs = ['say hello', ' and Hello'];
    const divs = spans(strs);
    const touched = new Set<HTMLElement>();
    const matches = findMatches(strs, [false, false], 'hello');
    expect(matches).toHaveLength(2);

    const current = applyHighlights(divs, strs, matches, 1, touched);
    expect(divs[0]!.querySelectorAll('mark')).toHaveLength(1);
    expect(divs[1]!.querySelector('mark.search-hit-current')?.textContent).toBe('Hello');
    expect(current).toHaveLength(1);
    expect(divs[0]!.textContent).toBe('say hello');

    applyHighlights(divs, strs, [], null, touched);
    expect(divs[0]!.querySelector('mark')).toBeNull();
    expect(divs[1]!.textContent).toBe(' and Hello');
  });
});
