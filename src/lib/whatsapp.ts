const INDIA_COUNTRY_CODE = '91';

export function normalizeIndianMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = INDIA_COUNTRY_CODE + digits;
  if (digits.length !== 12 || !digits.startsWith(INDIA_COUNTRY_CODE)) return null;
  if (!/^[6-9]/.test(digits.slice(2))) return null;
  return digits;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function buildSmsUrl(phone: string, message: string): string {
  const local = phone.length === 12 && phone.startsWith(INDIA_COUNTRY_CODE) ? phone.slice(2) : phone;
  return `sms:+${INDIA_COUNTRY_CODE}${local}?&body=${encodeURIComponent(message)}`;
}

export function formatDisplayPhone(normalized: string | null): string {
  if (!normalized) return 'Not valid';
  if (normalized.length === 12 && normalized.startsWith(INDIA_COUNTRY_CODE)) {
    return `+91 ${normalized.slice(2, 7)} ${normalized.slice(7)}`;
  }
  return normalized;
}
