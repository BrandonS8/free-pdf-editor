import type { FieldKind } from './types';

type KeywordTable = Array<[FieldKind, RegExp]>;

/**
 * Label keyword tables per language, checked in order (more specific kinds first).
 * Add a language by adding an entry here; unknown locales fall back to English.
 * Patterns run on the lower-cased label text.
 */
export const KIND_KEYWORDS: Record<string, KeywordTable> = {
  en: [
    ['signature', /\bsign(ature|ed)?\b|\bsignatory\b/],
    ['initials', /\binitials?\b/],
    ['dob', /\b(dob|birth\s?day|birth\s?date|date\s+of\s+birth|born)\b/],
    ['email', /\be-?mail\b/],
    ['phone', /\b(phone|telephone|tel|mobile|cell(ular)?|fax)\b/],
    ['zip', /\b(zip|postal|post\s?code|postcode)\b/],
    ['firstName', /\b(first|given)\s+name\b|\bforename\b/],
    ['lastName', /\b(last|family)\s+name\b|\bsurname\b/],
    ['company', /\b(company|employer|organi[sz]ation|business)\b/],
    ['jobTitle', /\b(job\s+title|position|occupation|title)\b/],
    ['country', /\bcountry\b/],
    ['state', /\b(state|province|county|region)\b/],
    ['city', /\b(city|town|municipality)\b/],
    ['address', /\b(address|street|apt|apartment|suite|unit)\b/],
    ['date', /\bdate\b|\btoday\b/],
    ['name', /\bname\b|\bapplicant\b|\bprint(ed)?\b/],
  ],
};

/** Guess the semantic kind of a field from its label. */
export function guessKind(label: string, locale = 'en'): FieldKind {
  const text = label.toLowerCase();
  if (!text.trim()) return 'generic';
  const lang = locale.split('-')[0]!.toLowerCase();
  const table = KIND_KEYWORDS[lang] ?? KIND_KEYWORDS.en!;
  for (const [kind, re] of table) if (re.test(text)) return kind;
  return 'generic';
}
