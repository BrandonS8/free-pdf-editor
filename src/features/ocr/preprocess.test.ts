import { describe, expect, it } from 'vitest';
import { enhanceContrast } from './preprocess';

describe('enhanceContrast', () => {
  it('stretches a low-contrast image to the full range, in grayscale', () => {
    const px = new Uint8ClampedArray(400); // 100 pixels
    for (let i = 0; i < 100; i++) {
      const v = i < 50 ? 100 : 160;
      px.set([v, v, v, 255], i * 4);
    }
    enhanceContrast(px);
    expect(px[0]).toBe(0);
    expect(px[99 * 4]).toBe(255);
    expect(px[0]).toBe(px[1]);
    expect(px[3]).toBe(255);
  });
  it('leaves a flat image flat', () => {
    const px = new Uint8ClampedArray(40).fill(200);
    enhanceContrast(px);
    expect(new Set(px).size).toBe(1);
  });
});
