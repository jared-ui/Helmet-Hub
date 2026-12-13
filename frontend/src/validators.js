// Form rules shared by sign-up, profile, password and staff forms.
// The backend checks the same rules (config.php: phPhoneOrNull, passwordProblem, cleanPersonName).

// ---------- Mobile number: Philippine format, exactly 11 digits (09XXXXXXXXX) ----------
export const PHONE_HINT = '11 digits, starts with 09 (e.g. 09171234567)';

// Keep digits only, max 11, while typing. "+63 917..." becomes "0917...".
export function cleanPhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('63') && digits.length > 10) digits = '0' + digits.slice(2);
  return digits.slice(0, 11);
}

export function phoneProblem(value) {
  const v = String(value || '');
  if (v === '') return 'Enter your mobile number.';
  if (!/^09\d{9}$/.test(v)) return 'Mobile number must be 11 digits and start with 09 (e.g. 09171234567).';
  return '';
}

// ---------- Password: same rules as PASKIL ----------
export const PASSWORD_RULES = [
  { id: 'len', label: '8+ characters', test: (v) => v.length >= 8 },
  { id: 'upper', label: 'an uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { id: 'lower', label: 'a lowercase letter', test: (v) => /[a-z]/.test(v) },
  { id: 'num', label: 'a number', test: (v) => /[0-9]/.test(v) },
  { id: 'sym', label: 'a symbol', test: (v) => /[^A-Za-z0-9]/.test(v) },
];

export const PASSWORD_HINT = 'Use 8 or more characters with a mix of upper and lowercase letters, numbers & symbols';

export function missingPasswordRules(value) {
  const v = String(value || '');
  return PASSWORD_RULES.filter((r) => !r.test(v)).map((r) => r.label);
}

export function isPasswordStrong(value) {
  return missingPasswordRules(value).length === 0;
}

export function passwordProblem(value) {
  const missing = missingPasswordRules(value);
  return missing.length ? `Password needs ${missing.join(', ')}.` : '';
}

// ---------- Names ----------
// Letters (including ñ and accents), spaces, hyphens, periods and apostrophes only.
export function cleanName(value) {
  return String(value || '').replace(/[^\p{L}\s.'-]/gu, '').replace(/\s{2,}/g, ' ');
}

// Middle initial is optional: letters only, max 2 (e.g. "A" or "MA"), shown as "A."
export function cleanMiddleInitial(value) {
  return String(value || '').replace(/[^\p{L}]/gu, '').slice(0, 2).toUpperCase();
}
