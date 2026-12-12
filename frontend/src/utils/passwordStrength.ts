export type Strength = 'weak' | 'fair' | 'strong';

const variety = (pw: string) =>
  [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(re => re.test(pw)).length;

/** Same rule the Security Auditor uses: under 12 characters or fewer than 3 character types. */
export const isWeakPassword = (pw: string) => !pw || pw.length < 12 || variety(pw) < 3;

export const passwordStrength = (pw: string): Strength => {
  if (isWeakPassword(pw)) return 'weak';
  return pw.length >= 16 && variety(pw) === 4 ? 'strong' : 'fair';
};

export const STRENGTH_COLOR: Record<Strength, string> = {
  weak: '#F43F5E',
  fair: '#F59E0B',
  strong: '#00E65B',
};
