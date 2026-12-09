/** Preset regular expressions for search-and-redact. All are global; create copies before use. */

export interface TextPattern {
  id: string;
  label: string;
  regex: RegExp;
}

export const PATTERNS: Record<string, TextPattern> = {
  email: {
    id: 'email',
    label: 'Email addresses',
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
  },
  phone: {
    id: 'phone',
    label: 'Phone numbers',
    regex:
      /(?<![\w])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?![\w])/g,
  },
  ssn: {
    id: 'ssn',
    label: 'US Social Security numbers',
    regex: /(?<!\d)(?!000|666|9\d\d)\d{3}[- ]?(?!00)\d{2}[- ]?(?!0000)\d{4}(?!\d)/g,
  },
  creditCard: {
    id: 'creditCard',
    label: 'Payment card numbers',
    regex: /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
  },
  iban: {
    id: 'iban',
    label: 'IBAN',
    regex: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g,
  },
  url: {
    id: 'url',
    label: 'Web addresses',
    regex: /\b(?:https?:\/\/|www\.)[^\s<>"')]+/g,
  },
  ipv4: {
    id: 'ipv4',
    label: 'IPv4 addresses',
    regex: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g,
  },
  date: {
    id: 'date',
    label: 'Dates',
    regex: /\b(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g,
  },
};

/** Luhn check, to cut false positives of the card pattern. */
export function luhnValid(s: string): boolean {
  const d = s.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}
