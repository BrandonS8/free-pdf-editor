import type { FieldKind, FieldTarget } from './types';

export interface AutofillProfile {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  company: string;
  title: string;
  /** ISO date, YYYY-MM-DD. */
  dob: string;
}

export const emptyProfile = (): AutofillProfile => ({
  fullName: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address1: '',
  address2: '',
  city: '',
  state: '',
  zip: '',
  country: '',
  company: '',
  title: '',
  dob: '',
});

export type DateStyle = 'numeric' | 'long' | 'iso';

/** Format a date for `locale` (numeric = locale short form with 2-digit day/month). */
export function formatDate(date: Date, locale = 'en-US', style: DateStyle = 'numeric'): string {
  if (style === 'iso') {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  }
  try {
    const opts: Intl.DateTimeFormatOptions =
      style === 'long'
        ? { year: 'numeric', month: 'long', day: 'numeric' }
        : { year: 'numeric', month: '2-digit', day: '2-digit' };
    return new Intl.DateTimeFormat(locale, opts).format(date);
  } catch {
    return formatDate(date, 'en-US', style);
  }
}

/** Parse YYYY-MM-DD as a local date (avoids the UTC shift of `new Date(iso)`). */
export function parseIsoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

const initialsOf = (p: AutofillProfile): string => {
  const first = p.firstName || p.fullName.split(/\s+/)[0] || '';
  const parts = p.fullName.trim().split(/\s+/);
  const last = p.lastName || (parts.length > 1 ? parts[parts.length - 1]! : '');
  return (first.charAt(0) + last.charAt(0)).toUpperCase();
};

/**
 * Suggested text for a field of semantic `kind`; `undefined` when the profile has nothing for it
 * (signatures are never auto-filled: use the signature tool).
 */
export function suggestValue(
  kind: FieldKind,
  profile: Partial<AutofillProfile>,
  today: Date = new Date(),
  locale = 'en-US',
): string | undefined {
  const p = { ...emptyProfile(), ...profile };
  let v: string;
  switch (kind) {
    case 'name':
      v = p.fullName || `${p.firstName} ${p.lastName}`.trim();
      break;
    case 'firstName':
      v = p.firstName || p.fullName.split(/\s+/)[0] || '';
      break;
    case 'lastName': {
      const parts = p.fullName.trim().split(/\s+/);
      v = p.lastName || (parts.length > 1 ? parts[parts.length - 1]! : '');
      break;
    }
    case 'email':
      v = p.email;
      break;
    case 'phone':
      v = p.phone;
      break;
    case 'address':
      v = p.address1;
      break;
    case 'city':
      v = p.city;
      break;
    case 'state':
      v = p.state;
      break;
    case 'zip':
      v = p.zip;
      break;
    case 'country':
      v = p.country;
      break;
    case 'company':
      v = p.company;
      break;
    case 'jobTitle':
      v = p.title;
      break;
    case 'initials':
      v = initialsOf(p);
      break;
    case 'date':
      v = formatDate(today, locale);
      break;
    case 'dob': {
      const d = parseIsoDate(p.dob);
      v = d ? formatDate(d, locale) : '';
      break;
    }
    default:
      v = '';
  }
  v = v.trim();
  return v ? v : undefined;
}

/**
 * Value for a detected target. Continuation lines of an address (second line, same label)
 * get `address2`; comb targets are trimmed to their cell count and stripped of spaces/dashes.
 */
export function suggestForTarget(
  target: FieldTarget,
  profile: Partial<AutofillProfile>,
  today: Date = new Date(),
  locale = 'en-US',
  opts: { secondLine?: boolean } = {},
): string | undefined {
  if (target.shape === 'checkbox') return undefined;
  let v = opts.secondLine && target.kind === 'address' ? profile.address2?.trim() || undefined : suggestValue(target.kind, profile, today, locale);
  if (v && target.comb) v = v.replace(/[\s-]/g, '').slice(0, target.comb);
  return v;
}
