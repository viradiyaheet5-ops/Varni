// Indian vehicle registration number normalization, validation and classification.

export type VehicleClass = 'two_wheeler' | 'four_wheeler' | 'other_motor' | 'invalid';

export interface RegNormalizeResult {
  normalized: string; // canonical "MH01AB1234" form (no spaces)
  display: string; // "MH 01 AB 1234" grouped form
  valid: boolean;
  error?: string;
}

// Indian plates: 2 state codes + optional 3rd code? Official format:
// MH/01/AB/1234, BH series, optional zero-padded series digits.
// Regex covers standard 2-digit RTO + 1-3 letter series + 1-4 digit number,
// and legacy plates with fewer letters (e.g. GJ01A1234, MH12 old formats).
const REGEX = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/;

/**
 * Normalize an Indian vehicle registration number:
 * - uppercase, remove spaces, hyphens, dots
 * - zero-pad the RTO segment to 2 digits (GJ1 -> GJ01)
 * - validate structure
 */
export function normalizeRegNumber(input: string): RegNormalizeResult {
  const raw = (input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!raw) return { normalized: '', display: '', valid: false, error: 'Registration number is blank' };
  if (raw.length < 6) return { normalized: raw, display: raw, valid: false, error: 'Too short to be a valid Indian registration number' };
  if (raw.length > 11) return { normalized: raw, display: raw, valid: false, error: 'Too long to be a valid Indian registration number' };

  // state code = first 2 letters
  if (!/^[A-Z]{2}/.test(raw)) {
    return { normalized: raw, display: raw, valid: false, error: 'Must start with a 2-letter state code (e.g. MH, GJ, DL)' };
  }

  let rest = raw.slice(2);
  // RTO code: 1-2 digits (zero-pad single digit to 2)
  const rtoMatch = rest.match(/^(\d{1,2})(?=[A-Z\d])/);
  if (!rtoMatch) {
    return { normalized: raw, display: raw, valid: false, error: 'Missing RTO office number after the state code' };
  }
  const rto = rtoMatch[1].padStart(2, '0');
  rest = rest.slice(rtoMatch[1].length);
  if (rto === '00') {
    return { normalized: raw, display: raw, valid: false, error: 'RTO office number cannot be 00 — a letter may have been misread as a digit (e.g. O/0/I/1)' };
  }

  // series: 0-3 letters, then 1-4 digits
  const seriesMatch = rest.match(/^([A-Z]{0,3})(\d{1,4})$/);
  if (!seriesMatch) {
    return { normalized: raw, display: raw, valid: false, error: 'Format should be: state code + RTO number + letters + number (e.g. MH 01 AB 1234)' };
  }

  const [, series, num] = seriesMatch;
  const normalized = raw.slice(0, 2) + rto + series + num;
  const valid = REGEX.test(normalized);
  const display = `${raw.slice(0, 2)} ${rto} ${series || ''} ${num}`.replace(/\s+/g, ' ').trim();
  return {
    normalized,
    display,
    valid: valid && normalized.length >= 7,
    error: valid ? undefined : 'Does not match a valid Indian registration format',
  };
}

/** Classify a vehicle into two-wheeler / four-wheeler / other motor. */
export function classifyVehicle(makeModelText: string, vehicleTypeHint?: string | null): Exclude<VehicleClass, 'invalid'> {
  const hint = (vehicleTypeHint ?? '').toLowerCase();
  if (hint.includes('two') || hint.includes('scooter') || hint.includes('motorcycle') || hint.includes('bike')) return 'two_wheeler';
  if (hint.includes('four') || hint.includes('car') || hint.includes('private')) return 'four_wheeler';
  if (hint.includes('commercial') || hint.includes('goods') || hint.includes('public') || hint.includes('bus') || hint.includes('truck')) return 'other_motor';

  const text = makeModelText.toLowerCase();

  const fourWheelerWords = ['car', 'suv', 'sedan', 'hatchback', 'muv', 'jeep', 'van', 'maruti', 'swift', 'baleno', 'wagon', 'alto', 'dzire', 'creta', 'venue', 'santro', 'i10', 'i20', 'aura', 'verna', 'city', 'amaze', 'civic', 'camry', 'innova', 'fortuner', 'scorpio', 'bolero', 'xuv', 'thar', 'nexon', 'punch', 'harrier', 'safari', 'altroz', 'tiago', 'polo', 'vento', 'slavia', 'kushaq', 'ekon', 'eeco', 'omni', 'ertiga', 'xl6', 'carens', 'sonet', 'seltos', ' Hector', ' duster ', 'kilorenan', 'kwid', 'triber', 'kiger', 'trooper', 'sumo', 'sierra', 'harrier'];

  const twoWheelerWords = ['bike', 'motorcycle', 'scooter', 'scooty', 'splendor', 'shine', 'passion', 'hero', 'honda activa', 'activa', 'jupiter', 'vespa', 'fascino', 'ray', 'dio', 'cb ', 'pulsar', 'ns200', 'apache', 'rtr', 'mt-15', 'fz', 'r15', 'royal enfield', 'bullet', 'classic 350', 'himalayan', 'hunter', 'ninja', 'duke', 'swift bike'];

  for (const w of twoWheelerWords) {
    if (text.includes(w.trim())) return 'two_wheeler';
  }
  for (const w of fourWheelerWords) {
    if (text.includes(w.trim())) return 'four_wheeler';
  }
  if (text.includes('commercial') || text.includes('truck') || text.includes('lorry') || text.includes('tempo') || text.includes('auto rickshaw') || text.includes('three wheeler') || text.includes('e-rickshaw') || text.includes('bus')) {
    return 'other_motor';
  }
  // uncertain — default to four wheeler if any model words suggest it, else other
  return 'other_motor';
}

/** Map classification to the CRM's vehicle_type column. */
export function toVehicleType(cls: Exclude<VehicleClass, 'invalid'>): 'car' | 'bike' | 'scooter' | 'commercial' | 'other' {
  switch (cls) {
    case 'four_wheeler': return 'car';
    case 'two_wheeler': return 'bike';
    case 'other_motor': return 'commercial';
  }
}

/** Friendly label for UI. */
export function classLabel(cls: Exclude<VehicleClass, 'invalid'>): string {
  switch (cls) {
    case 'two_wheeler': return 'Two-Wheeler';
    case 'four_wheeler': return 'Four-Wheeler';
    case 'other_motor': return 'Other Motor (commercial/other)';
  }
}
