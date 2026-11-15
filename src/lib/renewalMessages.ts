import type { CommunicationLanguage, Policy, Vehicle } from '@/types';
import { formatDate, formatINR } from '@/lib/utils';

export type RenewalTemplateKey =
  | 'renewal_30' | 'renewal_15' | 'renewal_7' | 'renewal_1' | 'expiry_day' | 'overdue'
  | 'vehicle_insurance' | 'vehicle_puc' | 'vehicle_fitness' | 'vehicle_rc' | 'vehicle_permit';

export const TEMPLATE_LABELS: Record<RenewalTemplateKey, string> = {
  renewal_30: '30-day renewal reminder',
  renewal_15: '15-day reminder',
  renewal_7: '7-day reminder',
  renewal_1: '1-day reminder',
  expiry_day: 'Expiry-day reminder',
  overdue: 'Overdue renewal',
  vehicle_insurance: 'Vehicle insurance renewal',
  vehicle_puc: 'PUC expiry',
  vehicle_fitness: 'Fitness expiry',
  vehicle_rc: 'RC expiry',
  vehicle_permit: 'Permit expiry',
};

export const POLICY_TEMPLATE_KEYS: RenewalTemplateKey[] = ['renewal_30', 'renewal_15', 'renewal_7', 'renewal_1', 'expiry_day', 'overdue'];

export const LANGUAGE_OPTIONS: { value: CommunicationLanguage; label: string }[] = [
  { value: 'english', label: 'English' },
  { value: 'gujarati', label: 'Gujarati' },
  { value: 'hinglish', label: 'Hinglish' },
];

export type VehicleDocKey = 'insurance' | 'puc' | 'fitness' | 'rc' | 'permit';

export interface VehicleDocDef {
  key: VehicleDocKey;
  label: string;
  column: 'insurance_expiry' | 'puc_expiry' | 'fitness_expiry' | 'rc_expiry' | 'permit_expiry';
  templateKey: RenewalTemplateKey;
}

export const VEHICLE_DOCS: VehicleDocDef[] = [
  { key: 'insurance', label: 'Insurance', column: 'insurance_expiry', templateKey: 'vehicle_insurance' },
  { key: 'puc', label: 'PUC', column: 'puc_expiry', templateKey: 'vehicle_puc' },
  { key: 'fitness', label: 'Fitness', column: 'fitness_expiry', templateKey: 'vehicle_fitness' },
  { key: 'rc', label: 'RC', column: 'rc_expiry', templateKey: 'vehicle_rc' },
  { key: 'permit', label: 'Permit', column: 'permit_expiry', templateKey: 'vehicle_permit' },
];

export type RenewalSubject =
  | { id: string; kind: 'policy'; label: string; expiryDate: string | null; defaultTemplate: RenewalTemplateKey; policy: Policy }
  | { id: string; kind: 'vehicle'; label: string; expiryDate: string; defaultTemplate: RenewalTemplateKey; vehicle: Vehicle; doc: VehicleDocDef };

export function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - todayUtc) / 86400000);
}

export function suggestPolicyTemplate(expiryDate: string | null): RenewalTemplateKey {
  const days = daysUntil(expiryDate);
  if (days == null) return 'renewal_30';
  if (days < 0) return 'overdue';
  if (days === 0) return 'expiry_day';
  if (days <= 1) return 'renewal_1';
  if (days <= 7) return 'renewal_7';
  if (days <= 15) return 'renewal_15';
  return 'renewal_30';
}

export function buildPolicySubject(policy: Policy): RenewalSubject {
  return {
    id: `policy:${policy.id}`,
    kind: 'policy',
    label: `${policy.insurer} - ${policy.policy_number}`,
    expiryDate: policy.expiry_date,
    defaultTemplate: suggestPolicyTemplate(policy.expiry_date),
    policy,
  };
}

export function buildVehicleSubjects(vehicle: Vehicle): RenewalSubject[] {
  return VEHICLE_DOCS.flatMap((doc) => {
    const expiry = vehicle[doc.column];
    if (!expiry) return [];
    return [{
      id: `vehicle:${vehicle.id}:${doc.key}`,
      kind: 'vehicle' as const,
      label: `${doc.label} - ${vehicle.registration_number}`,
      expiryDate: expiry,
      defaultTemplate: doc.templateKey,
      vehicle,
      doc,
    }];
  });
}

export function templatesForSubject(subject: RenewalSubject): RenewalTemplateKey[] {
  return subject.kind === 'policy' ? POLICY_TEMPLATE_KEYS : [subject.doc.templateKey];
}

const POLICY_TYPE_LABELS: Record<CommunicationLanguage, Record<Policy['policy_type'], string>> = {
  english: { life: 'life', health: 'health', motor: 'motor', general: 'general' },
  hinglish: { life: 'life', health: 'health', motor: 'motor', general: 'general' },
  gujarati: { life: 'જીવન', health: 'આરોગ્ય', motor: 'મોટર', general: 'સામાન્ય' },
};

const TEMPLATES: Record<RenewalTemplateKey, Record<CommunicationLanguage, string>> = {
  renewal_30: {
    english: 'Hello {name},\n\nThis is a reminder that your {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) is due for renewal on {expiry}.\nPremium: {premium}\n\nPlease renew before the due date so your cover continues without a break. Reply here if you would like help.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nYeh reminder hai ki aapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) ka renewal {expiry} ko due hai.\nPremium: {premium}\n\nKripya due date se pehle renew karwa lijiye taaki aapka cover bina ruke chalta rahe. Koi sawaal ho to reply karein.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nયાદ અપાવવાનું કે તમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) નું નવીકરણ {expiry} ના રોજ થવાનું છે.\nપ્રીમિયમ: {premium}\n\nકૃપા કરીને નિયત તારીખ પહેલાં નવીકરણ કરાવો, જેથી તમારું કવચ અવિરત ચાલુ રહે. મદદ જોઈતી હોય તો જણાવશો.\n\nઆભાર,\n{agent}',
  },
  renewal_15: {
    english: 'Hello {name},\n\nYour {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) expires in 15 days, on {expiry}.\nPremium: {premium}\n\nPlease arrange the renewal soon to avoid any gap in cover.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) 15 din mein, {expiry} ko expire ho rahi hai.\nPremium: {premium}\n\nCover mein gap na aaye, isliye jaldi renewal karwa lijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) 15 દિવસમાં, {expiry} ના રોજ સમાપ્ત થાય છે.\nપ્રીમિયમ: {premium}\n\nકવચમાં અંતર ન પડે તે માટે કૃપા કરીને વહેલું નવીકરણ કરાવો.\n\nઆભાર,\n{agent}',
  },
  renewal_7: {
    english: 'Hello {name},\n\nYour {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) expires in 7 days, on {expiry}.\nPremium: {premium}\n\nPlease confirm the renewal this week so your family stays protected.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) 7 din mein, {expiry} ko expire ho rahi hai.\nPremium: {premium}\n\nIs hafte renewal confirm kar dijiye taaki parivaar ki suraksha bani rahe.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) 7 દિવસમાં, {expiry} ના રોજ સમાપ્ત થાય છે.\nપ્રીમિયમ: {premium}\n\nકૃપા કરીને આ અઠવાડિયે નવીકરણની પુષ્ટિ કરો, જેથી તમારો પરિવાર સુરક્ષિત રહે.\n\nઆભાર,\n{agent}',
  },
  renewal_1: {
    english: 'Hello {name},\n\nReminder: your {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) expires tomorrow, {expiry}.\nPremium: {premium}\n\nPlease renew today to keep your cover active.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nReminder: aapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) kal, {expiry} ko expire ho rahi hai.\nPremium: {premium}\n\nCover active rakhne ke liye aaj hi renewal kar dijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nયાદ અપાવવાનું કે તમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) આવતીકાલે, {expiry} ના રોજ સમાપ્ત થાય છે.\nપ્રીમિયમ: {premium}\n\nકવચ ચાલુ રાખવા માટે કૃપા કરીને આજે જ નવીકરણ કરાવો.\n\nઆભાર,\n{agent}',
  },
  expiry_day: {
    english: 'Hello {name},\n\nYour {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) expires today, {expiry}.\nPremium: {premium}\n\nPlease renew today to avoid a lapse in cover. Let me know if you need help with the payment.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) aaj, {expiry} ko expire ho rahi hai.\nPremium: {premium}\n\nCover lapse na ho, isliye aaj renewal karwa lijiye. Payment mein madad chahiye to batayein.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) આજે, {expiry} ના રોજ સમાપ્ત થાય છે.\nપ્રીમિયમ: {premium}\n\nકવચ બંધ ન પડે તે માટે આજે જ નવીકરણ કરાવો. ચુકવણીમાં મદદ જોઈતી હોય તો જણાવશો.\n\nઆભાર,\n{agent}',
  },
  overdue: {
    english: 'Hello {name},\n\nYour {policy_type} insurance policy with {insurer} (Policy No. {policy_number}) expired on {expiry}, and the renewal is now overdue.\nPremium: {premium}\n\nPlease renew as soon as possible. Being without cover can leave you and your family exposed. I am happy to help you complete it.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki {policy_type} insurance policy ({insurer}, Policy No. {policy_number}) {expiry} ko expire ho chuki hai aur renewal overdue hai.\nPremium: {premium}\n\nKripya jaldi se jaldi renew karwa lijiye. Bina cover ke aap aur parivaar risk mein reh sakte hain. Main madad ke liye taiyaar hoon.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારી {policy_type} વીમા પૉલિસી ({insurer}, પૉલિસી નંબર {policy_number}) {expiry} ના રોજ સમાપ્ત થઈ ગઈ છે અને નવીકરણ બાકી છે.\nપ્રીમિયમ: {premium}\n\nકૃપા કરીને શક્ય એટલું જલ્દી નવીકરણ કરાવો. વીમા વગર તમારું અને પરિવારનું જોખમ વધી શકે છે. પ્રક્રિયામાં મદદ માટે હું તૈયાર છું.\n\nઆભાર,\n{agent}',
  },
  vehicle_insurance: {
    english: 'Hello {name},\n\nThe insurance for your vehicle {vehicle} ({reg}) expires on {expiry}. Driving without valid insurance is an offence, so please renew on time.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki gaadi {vehicle} ({reg}) ka insurance {expiry} ko expire ho raha hai. Bina valid insurance gaadi chalana offence hai, isliye samay par renewal karwa lijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારા વાહન {vehicle} ({reg}) નો વીમો {expiry} ના રોજ સમાપ્ત થાય છે. માન્ય વીમા વગર વાહન ચલાવવું ગુનો છે, તેથી કૃપા કરીને સમયસર નવીકરણ કરાવો.\n\nઆભાર,\n{agent}',
  },
  vehicle_puc: {
    english: 'Hello {name},\n\nThe PUC (pollution under control) certificate for your vehicle {vehicle} ({reg}) expires on {expiry}. Please get a fresh PUC test done before then.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki gaadi {vehicle} ({reg}) ka PUC certificate {expiry} ko expire ho raha hai. Kripya pehle hi naya PUC test karwa lijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારા વાહન {vehicle} ({reg}) નું PUC (પ્રદૂષણ નિયંત્રણ) પ્રમાણપત્ર {expiry} ના રોજ સમાપ્ત થાય છે. તે પહેલાં નવું PUC કઢાવી લેશો.\n\nઆભાર,\n{agent}',
  },
  vehicle_fitness: {
    english: 'Hello {name},\n\nThe fitness certificate for your vehicle {vehicle} ({reg}) expires on {expiry}. Please schedule the fitness test in advance.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki gaadi {vehicle} ({reg}) ka fitness certificate {expiry} ko expire ho raha hai. Kripya fitness test pehle se schedule kar lijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારા વાહન {vehicle} ({reg}) નું ફિટનેસ સર્ટિફિકેટ {expiry} ના રોજ સમાપ્ત થાય છે. કૃપા કરીને અગાઉથી ફિટનેસ ટેસ્ટ બુક કરાવો.\n\nઆભાર,\n{agent}',
  },
  vehicle_rc: {
    english: 'Hello {name},\n\nThe RC (registration certificate) for your vehicle {vehicle} ({reg}) needs renewal by {expiry}. Please keep the documents ready so we can complete it on time.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki gaadi {vehicle} ({reg}) ka RC {expiry} tak renew karna hai. Kripya documents taiyaar rakhein taaki samay par kaam ho sake.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારા વાહન {vehicle} ({reg}) નું RC (રજિસ્ટ્રેશન પ્રમાણપત્ર) {expiry} સુધીમાં નવીકરણ કરાવવાનું છે. સમયસર કામ થઈ શકે તે માટે કૃપા કરીને દસ્તાવેજો તૈયાર રાખો.\n\nઆભાર,\n{agent}',
  },
  vehicle_permit: {
    english: 'Hello {name},\n\nThe permit for your vehicle {vehicle} ({reg}) expires on {expiry}. Please arrange the permit renewal before the due date.\n\nRegards,\n{agent}',
    hinglish: 'Namaste {name} ji,\n\nAapki gaadi {vehicle} ({reg}) ka permit {expiry} ko expire ho raha hai. Kripya due date se pehle permit renewal karwa lijiye.\n\nDhanyavaad,\n{agent}',
    gujarati: 'નમસ્તે {name},\n\nતમારા વાહન {vehicle} ({reg}) ની પરમિટ {expiry} ના રોજ સમાપ્ત થાય છે. કૃપા કરીને નિયત તારીખ પહેલાં પરમિટ નવીકરણ કરાવો.\n\nઆભાર,\n{agent}',
  },
};

interface MessageFields {
  name: string;
  agent: string;
  policy_type?: string;
  insurer?: string;
  policy_number?: string;
  expiry?: string;
  premium?: string;
  vehicle?: string;
  reg?: string;
}

function fillTemplate(template: string, fields: MessageFields): string {
  return template
    .split('\n')
    .filter((line) => {
      const tokens = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      return tokens.every((token) => {
        const value = fields[token as keyof MessageFields];
        return value != null && value !== '';
      });
    })
    .map((line) => line.replace(/\{(\w+)\}/g, (_, token: string) => fields[token as keyof MessageFields] ?? ''))
    .join('\n');
}

export function renderRenewalMessage(
  subject: RenewalSubject,
  templateKey: RenewalTemplateKey,
  language: CommunicationLanguage,
  customerName: string,
  agentName: string,
): string {
  const base = { name: customerName, agent: agentName };
  if (subject.kind === 'policy') {
    const { policy } = subject;
    return fillTemplate(TEMPLATES[templateKey][language], {
      ...base,
      policy_type: POLICY_TYPE_LABELS[language][policy.policy_type],
      insurer: policy.insurer,
      policy_number: policy.policy_number,
      expiry: formatDate(policy.expiry_date),
      premium: policy.premium != null ? formatINR(policy.premium) : undefined,
    });
  }
  const { vehicle } = subject;
  const vehicleName = [vehicle.make, vehicle.model].filter(Boolean).join(' ') || vehicle.registration_number;
  return fillTemplate(TEMPLATES[templateKey][language], {
    ...base,
    vehicle: vehicleName,
    reg: vehicle.registration_number,
    expiry: formatDate(subject.expiryDate),
  });
}
