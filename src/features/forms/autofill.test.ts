import { describe, expect, it } from 'vitest';
import { formatDate, parseIsoDate, suggestForTarget, suggestValue } from './autofill';
import type { AutofillProfile } from './autofill';
import type { FieldTarget } from './types';

const profile: Partial<AutofillProfile> = {
  fullName: 'Ada Byron Lovelace',
  email: 'ada@example.com',
  phone: '555-0100',
  address1: '1 Analytical Way',
  address2: 'Apt 2',
  city: 'London',
  state: 'LDN',
  zip: '12345',
  country: 'UK',
  company: 'Engines Ltd',
  title: 'Programmer',
  dob: '1815-12-10',
};
const today = new Date(2026, 11, 9);

describe('autofill', () => {
  it('suggests per kind', () => {
    expect(suggestValue('name', profile, today)).toBe('Ada Byron Lovelace');
    expect(suggestValue('firstName', profile, today)).toBe('Ada');
    expect(suggestValue('lastName', profile, today)).toBe('Lovelace');
    expect(suggestValue('initials', profile, today)).toBe('AL');
    expect(suggestValue('email', profile, today)).toBe('ada@example.com');
    expect(suggestValue('jobTitle', profile, today)).toBe('Programmer');
    expect(suggestValue('signature', profile, today)).toBeUndefined();
    expect(suggestValue('generic', profile, today)).toBeUndefined();
    expect(suggestValue('city', {}, today)).toBeUndefined();
    expect(suggestValue('name', { firstName: 'A', lastName: 'B' }, today)).toBe('A B');
  });

  it('formats dates by locale', () => {
    expect(suggestValue('date', profile, today, 'en-US')).toBe('12/09/2026');
    expect(suggestValue('date', profile, today, 'en-GB')).toBe('09/12/2026');
    expect(suggestValue('dob', profile, today, 'en-GB')).toBe('10/12/1815');
    expect(formatDate(today, 'en-US', 'iso')).toBe('2026-12-09');
    expect(formatDate(today, 'en-US', 'long')).toBe('December 9, 2026');
    expect(parseIsoDate('nope')).toBeNull();
  });

  it('adapts values to targets', () => {
    const t = (over: Partial<FieldTarget>): FieldTarget => ({
      id: 'x', pageIndex: 0, rect: { x: 0, y: 0, w: 10, h: 10 }, shape: 'underline', kind: 'zip', label: '', baselineY: 0, suggestedFontSize: 10, ...over,
    });
    expect(suggestForTarget(t({ shape: 'comb', comb: 5 }), { zip: '123 456-789' })).toBe('12345');
    expect(suggestForTarget(t({ kind: 'address' }), profile, today, 'en-US', { secondLine: true })).toBe('Apt 2');
    expect(suggestForTarget(t({ shape: 'checkbox' }), profile)).toBeUndefined();
  });
});
