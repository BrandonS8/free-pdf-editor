/**
 * Grayscale + auto-contrast, in place. Stretches the 1st..99th percentile of the luminance to
 * 0..255, which helps faint or grey scans. Pure over the pixel array so it can be unit tested.
 */
export function enhanceContrast(data: Uint8ClampedArray): void {
  const hist = new Uint32Array(256);
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    data[i] = data[i + 1] = data[i + 2] = y;
    hist[y]!++;
  }
  const cut = n * 0.01;
  let lo = 0;
  let acc = 0;
  while (lo < 255 && acc + hist[lo]! <= cut) acc += hist[lo++]!;
  let hi = 255;
  acc = 0;
  while (hi > 0 && acc + hist[hi]! <= cut) acc += hist[hi--]!;
  if (hi - lo < 16) return; // flat page: nothing sensible to stretch
  const scale = 255 / (hi - lo);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round((data[i]! - lo) * scale)));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
}
