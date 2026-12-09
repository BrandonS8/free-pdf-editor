export interface PasswordStrength {
  /** 0 (empty) to 4 (strong). */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

/** A rough hint, not a security guarantee: length plus character variety. */
export function passwordStrength(pw: string): PasswordStrength {
  if (pw.length === 0) return { score: 0, label: '' };
  let variety = 0;
  if (/[a-z]/.test(pw)) variety++;
  if (/[A-Z]/.test(pw)) variety++;
  if (/[0-9]/.test(pw)) variety++;
  if (/[^a-zA-Z0-9]/.test(pw)) variety++;
  let score = 1;
  if (pw.length >= 8 && variety >= 2) score = 2;
  if (pw.length >= 12 && variety >= 3) score = 3;
  if (pw.length >= 16 && variety >= 3) score = 4;
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'] as const;
  return { score: score as PasswordStrength['score'], label: labels[score]! };
}
