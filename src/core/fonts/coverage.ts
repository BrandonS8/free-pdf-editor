/** Character coverage checks. Pure: operates on code-point sets. */

export interface Charset {
  has(codePoint: number): boolean;
}

const isIgnorable = (cp: number): boolean =>
  cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0x200b || cp === 0xfeff || cp === 0xad;

/** Distinct characters of `text` that `charset` cannot draw (whitespace / controls ignored). */
export function missingChars(charset: Charset, text: string): string[] {
  const out = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isIgnorable(cp)) continue;
    if (!charset.has(cp)) out.add(ch);
  }
  return [...out];
}

/** Families (from `candidates`) that cover every character of `text`, in the given order. */
export function suggestFamilies(
  text: string,
  candidates: ReadonlyArray<{ family: string; charset: Charset }>,
  exclude?: string,
): string[] {
  return candidates
    .filter((c) => c.family !== exclude && missingChars(c.charset, text).length === 0)
    .map((c) => c.family);
}
