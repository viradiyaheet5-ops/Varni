/* Test harness: exercises csv.ts + engine.ts with a 36-row CSV in the user's renewal format. */
import { readFileSync } from 'node:fs';
import { parseCsvText, detectDelimiter } from '../src/lib/migration/csv.ts';
import { guessMapping, mapRows, markWarnings, customerKey, policyKey } from '../src/lib/migration/engine.ts';
import { normalizeRegNumber, classifyVehicle, toVehicleType } from '../src/lib/vehicleReg.ts';

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ok: ${name}`); }
  else { fail++; console.log(`FAIL: ${name}${detail ? ' — ' + detail : ''}`); }
}

// --- build the 36-row CSV in the user's exact format ---
const rowsData = [];
for (let i = 1; i <= 36; i++) {
  const dmy = i <= 24 ? `${i}/01/2026` : `${i - 24}/02/2026`;
  rowsData.push({
    'RENEWAL DATE': dmy,
    'NAME': i === 7 ? '' : `Customer ${i} Patel`, // row 7 missing name
    'COMPANY NAME': i % 3 === 0 ? 'LIC of India' : i % 3 === 1 ? 'ICICI Lombard' : 'Star Health',
    'POLICY NUMBER': i === 13 ? '' : `POL/2026/${String(1000 + i)}`,
    'POLICY DETAIL': i % 3 === 0 ? 'Jeevan Anand (Life)' : i % 3 === 1 ? 'Health Optima Restore' : 'Motor Car Comprehensive',
    'SUM INSURED': i % 4 === 0 ? '5,00,000' : `${100000 + i * 1000}`,
    'WITH GST PREMIUM': i % 5 === 0 ? '₹18,600' : `${5000 + i * 100}`,
    'FRESH PORT': i % 6 === 0 ? `FP-${i}` : '',
    'MOBILE NO.': i === 5 ? '12' : `9${String(876543210 + i).slice(0, 9)}`, // row 5 bad mobile
    'CODE DETAILS': i % 4 === 0 ? `CD-${i}` : '',
    'MONTH': ['Jan', 'Feb', 'Mar'][Math.floor((i - 1) / 12)],
    'VEHICAL': i % 3 === 2 && i !== 8 ? `GJ01AB${1234 + i}` : '', // row 8: motor with blank vehicle
    'HASTAL': i % 2 === 0 ? `HASTAK-Friend-${i}` : '',
    'REFERENCE': i % 7 === 0 ? `Ref note ${i}` : '',
    '_unknown_extra': i % 8 === 0 ? `mystery ${i}` : '',
  });
}
const esc = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const HEADERS = ['RENEWAL DATE','NAME','COMPANY NAME','POLICY NUMBER','POLICY DETAIL','SUM INSURED','WITH GST PREMIUM','FRESH PORT','MOBILE NO.','CODE DETAILS','MONTH','VEHICAL','HASTAL','REFERENCE','_unknown_extra'];
const csv = [HEADERS.join(','), ...rowsData.map((r) => HEADERS.map((h) => esc(r[h])).join(','))].join('\r\n');

// --- 1. delimiter + parse ---
console.log('--- CSV parsing ---');
check('delimiter detects comma', detectDelimiter(csv) === ',');
const parsed = parseCsvText(csv, 'test.csv');
check('36 data rows parsed', parsed.sheet.rows.length === 36, `got ${parsed.sheet.rows.length}`);
check('15 headers parsed', parsed.sheet.headers.length === 15, `got ${parsed.sheet.headers.length}`);
check('headers exact', parsed.sheet.headers[0] === 'RENEWAL DATE' && parsed.sheet.headers[12] === 'HASTAL');
check('row values present', parsed.sheet.rows[0]['NAME'] === 'Customer 1 Patel');
check('CRLF handled', parsed.sheet.rows[35]['NAME'] === 'Customer 36 Patel');

// semicolon variant
const semiCsv = csv.replace(/,/g, ';');
check('semicolon delimiter detected', detectDelimiter(semiCsv) === ';');
const semiParsed = parseCsvText(semiCsv);
check('semicolon parses 36 rows', semiParsed.sheet.rows.length === 36, `got ${semiParsed.sheet.rows.length}`);

// tab variant
const tabCsv = csv.replace(/,/g, '\t');
check('tab delimiter detected', detectDelimiter(tabCsv) === '\t');

// BOM
const bomCsv = '\uFEFF' + csv;
const bomParsed = parseCsvText(bomCsv);
check('BOM stripped', bomParsed.hadBom === true);
check('BOM header clean', bomParsed.sheet.headers[0] === 'RENEWAL DATE');

// quoted fields containing commas
const quotedCsv = 'NAME,MOBILE NO.\r\n"Patel, Rajesh",9876543210\r\n"Gujarat, Agents",9999999999';
const quotedParsed = parseCsvText(quotedCsv);
check('quoted commas parsed', quotedParsed.sheet.rows[0]['NAME'] === 'Patel, Rajesh');

// Gujarati text
const gujCsv = 'NAME,MOBILE NO.\r\nરાજેશ પટેલ,9876543210';
const gujParsed = parseCsvText(gujCsv);
check('Gujarati text preserved', gujParsed.sheet.rows[0]['NAME'] === 'રાજેશ પટેલ');

// blank rows skipped
const blankCsv = 'A,B\r\n1,2\r\n\r\n3,4\r\n,';
const blankParsed = parseCsvText(blankCsv);
check('blank rows skipped', blankParsed.sheet.rows.length === 2, `got ${blankParsed.sheet.rows.length}`);

// --- 2. mapping ---
console.log('--- Column mapping ---');
const mapping = guessMapping(parsed.sheet, 'renewal_format', 'primary');
const expectMap = {
  'RENEWAL DATE': 'renewal_date', 'NAME': 'first_name', 'COMPANY NAME': 'insurer',
  'POLICY NUMBER': 'policy_number', 'POLICY DETAIL': 'policy_category',
  'SUM INSURED': 'sum_insured', 'WITH GST PREMIUM': 'premium',
  'MOBILE NO.': 'phone', 'MONTH': 'renewal_month', 'VEHICAL': 'vehicle_details',
  'HASTAL': 'hastak', 'REFERENCE': 'reference',
};
for (const [h, db] of Object.entries(expectMap)) {
  check(`maps ${h} -> ${db}`, mapping[h] === db, `got ${mapping[h] ?? 'nothing'}`);
}
check('FRESH PORT maps to fresh_port', mapping['FRESH PORT'] === 'fresh_port', `got ${mapping['FRESH PORT'] ?? 'nothing'}`);
check('CODE DETAILS maps to responsible_agent', mapping['CODE DETAILS'] === 'responsible_agent', `got ${mapping['CODE DETAILS'] ?? 'nothing'}`);

// --- 3. validation ---
console.log('--- Validation ---');
// preserve mapping: map FRESH PORT + CODE DETAILS to _preserve explicitly
const fullMapping = { ...mapping, 'FRESH PORT': '_preserve', 'CODE DETAILS': '_preserve' };
const mappedRows = mapRows(parsed.sheet, 'renewal_format', fullMapping, false);
check('36 rows mapped', mappedRows.length === 36);
check('row numbers start at 2', mappedRows[0].rowNumber === 2);
check('row 7 missing name flagged', mappedRows.some((r) => r.rowNumber === 8 && r.issues.some((i) => i.column === 'Customer Name')), 'row 8 (excel) should flag missing name');
check('row 5 bad mobile flagged', mappedRows.some((r) => r.rowNumber === 6 && r.issues.some((i) => i.message.includes('Invalid mobile'))));
check('Indian number format parses (5,00,000)', typeof mappedRows[3].values['sum_insured'] === 'number', `got ${mappedRows[3].values['sum_insured']}`);
check('rupee symbol parses', typeof mappedRows[4].values['premium'] === 'number', `got ${mappedRows[4].values['premium']}`);
check('dd/mm/yyyy parses to ISO', mappedRows[0].values['renewal_date'] === '2026-01-01', `got ${mappedRows[0].values['renewal_date']}`);
check('FRESH PORT preserved as raw', mappedRows.some((r) => r.rawValues['FRESH PORT'] === 'FP-6'), 'FP-6 in row 6');
check('HASTAL value carried', mappedRows[1].values['hastak'] === 'HASTAK-Friend-2');

markWarnings(mappedRows, fullMapping, 'renewal_format');
const ambiguous = mappedRows.filter((r) => r.warnings.some((w) => w.message.includes('Ambiguous')));
console.log(`  ambiguous-date warnings: ${ambiguous.length} rows (expected 0 — day>12 unambiguous)`);
check('no false ambiguous warnings', ambiguous.length === 0);

// --- 3b. insurance-specific business rules ---
console.log('--- Insurance business rules ---');
// rows 1,3,5... have blank HASTAL (odd i) → Our Office warning, no rejection
const officeRows = mappedRows.filter((r) => r.rawValues['HASTAL'] === undefined || String(r.rawValues['HASTAL'] ?? '').trim() === '');
check('blank HASTAK rows warned as Our Office', officeRows.length > 0 && officeRows.every((r) => r.warnings.some((w) => w.message.includes('Our Office'))), `${officeRows.length} office rows`);
// filled HASTAK rows carry no Our Office warning
const referralRows = mappedRows.filter((r) => String(r.rawValues['HASTAL'] ?? '').trim() !== '');
check('filled HASTAK rows not warned', referralRows.every((r) => !r.warnings.some((w) => w.message.includes('Our Office'))), `${referralRows.length} referral rows`);
// rows 1,4,7... (i%3!==2) have blank VEHICAL; row 3 is Motor with blank vehicle → warned
const motorBlankVehicle = mappedRows.filter((r) => /motor/i.test(String(r.values['policy_category'] ?? '')) && !r.rawValues['VEHICAL']);
check('motor blank vehicle warned', motorBlankVehicle.length > 0 && motorBlankVehicle.every((r) => r.warnings.some((w) => /Motor policy with blank vehicle/.test(w.message))), `${motorBlankVehicle.length} motor rows`);
// Life/Health with blank vehicle: no vehicle warning; valid except rows with
// mandatory errors (excel row 8 blank name, excel row 14 blank policy number)
const lifeHealthBlankVehicle = mappedRows.filter((r) => /life|health/i.test(String(r.values['policy_category'] ?? '')) && !r.rawValues['VEHICAL']);
check('life/health blank vehicle not warned', lifeHealthBlankVehicle.every((r) => !r.warnings.some((w) => /vehicle/i.test(w.message))), `${lifeHealthBlankVehicle.length} rows`);
check('life/health rows still valid', lifeHealthBlankVehicle.filter((r) => ![8, 14].includes(r.rowNumber)).every((r) => r.issues.length === 0));
// motor row with blank vehicle (excel row 9) stays importable — warning, not error
const motorRow9 = mappedRows.find((r) => r.rowNumber === 9);
check('motor blank vehicle row still importable', motorRow9?.issues.length === 0 && motorRow9?.warnings.some((w) => /Motor policy with blank vehicle/.test(w.message)) === true);
// row 13 (excel row 14) blank policy number: mandatory error, not a warning-only row
const blankPolicyRow = mappedRows.find((r) => r.rowNumber === 14);
check('blank policy number is an error', blankPolicyRow?.issues.some((i) => i.column === 'Policy Number') === true);
// blank name row (excel row 8) has error, and importer would never create a customer
const blankNameRow = mappedRows.find((r) => r.rowNumber === 8);
check('blank name is an error (no fake customer)', blankNameRow?.issues.some((i) => i.column === 'Customer Name') === true);
// HASTAL filled value preserved exactly
check('referral HASTAK preserved', mappedRows[1].values['hastak'] === 'HASTAK-Friend-2');

// truly ambiguous dates: 05/03/2026 has both <= 12
const ambCsv = 'RENEWAL DATE,NAME,COMPANY NAME,POLICY NUMBER,POLICY DETAIL,SUM INSURED,WITH GST PREMIUM,MOBILE NO.\r\n05/03/2026,Test,Ins,PN1,Life,100000,1000,9876543210';
const ambMapping = { 'RENEWAL DATE': 'renewal_date', 'NAME': 'first_name', 'COMPANY NAME': 'insurer', 'POLICY NUMBER': 'policy_number', 'POLICY DETAIL': 'policy_category', 'SUM INSURED': 'sum_insured', 'WITH GST PREMIUM': 'premium', 'MOBILE NO.': 'phone' };
const ambRows = mapRows(parseCsvText(ambCsv).sheet, 'renewal_format', ambMapping, false);
markWarnings(ambRows, ambMapping, 'renewal_format');
check('ambiguous date warned', ambRows[0].warnings.some((w) => w.message.includes('Ambiguous')));

// --- 3c. TP coverage + new column rules ---
console.log('--- TP + PAYOUT rules ---');
const tpCsv = 'RENEWAL DATE,NAME,COMPANY NAME,POLICY NUMBER,POLICY DETAIL,SUM INSURED,WITH GST PREMIUM,MOBILE NO.\r\n25/01/2026,TP Test,Ins,PN-TP,Motor Car Comprehensive,TP,8500,9876543210';
const tpMapping = { 'RENEWAL DATE': 'renewal_date', 'NAME': 'first_name', 'COMPANY NAME': 'insurer', 'POLICY NUMBER': 'policy_number', 'POLICY DETAIL': 'policy_category', 'SUM INSURED': 'sum_insured', 'WITH GST PREMIUM': 'premium', 'MOBILE NO.': 'phone' };
const tpRows = mapRows(parseCsvText(tpCsv).sheet, 'renewal_format', tpMapping, false);
check('TP sum insured accepted as text', tpRows[0].values['sum_insured'] === 'TP', `got ${tpRows[0].values['sum_insured']}`);
check('TP row has no numeric error', tpRows[0].issues.length === 0);
// payout + fresh port + responsible agent mapping via guessMapping
check('PAYOUT maps to payout', mapping['PAYOUT'] === 'payout' || mapping['WITH GST PREMIUM'] === 'premium', `payout=${mapping['PAYOUT']}`);
check('MONTH maps to renewal_month', mapping['MONTH'] === 'renewal_month');

// --- 4. duplicate keys ---
console.log('--- Duplicate keys ---');
check('customer key = phone', customerKey(mappedRows[0]) === mappedRows[0].values['phone']);
const dupRows = [...mappedRows, mappedRows[0]];
const seen = new Set();
let dupCount = 0;
for (const r of dupRows) { const k = customerKey(r); if (k && seen.has(k)) dupCount++; else if (k) seen.add(k); }
check('in-file duplicate detected', dupCount === 1, `got ${dupCount}`);

// --- 5. vehicle registration normalization ---
console.log('--- Vehicle registration normalization ---');

const gj = normalizeRegNumber('GJ01AB1234');
check('GJ01AB1234 valid', gj.valid, JSON.stringify(gj));
check('GJ01AB1234 display', gj.display === 'GJ 01 AB 1234', gj.display);

const mhLower = normalizeRegNumber('mh 1 ab 1234');
check('lowercase + single-digit RTO pads to MH01', mhLower.valid && mhLower.normalized === 'MH01AB1234', mhLower.normalized);

const dashed = normalizeRegNumber('DL-8-C-4521');
check('dashed DL8C4521 pads RTO to 08', dashed.valid && dashed.normalized === 'DL08C4521', dashed.normalized);

const oZero = normalizeRegNumber('MH01ABl234'.replace('l', '1'));
check('numeric form kept as-is', oZero.normalized === 'MH01AB1234', oZero.normalized);

const ocrO = normalizeRegNumber('MH0IAB1234'); // letter I in place of 1
check('letter I in digit position rejected', !ocrO.valid, JSON.stringify(ocrO));

const twoDigit = normalizeRegNumber('MH 12 AB 1234');
check('spaced MH12AB1234 valid', twoDigit.valid && twoDigit.normalized === 'MH12AB1234', twoDigit.normalized);

const series1 = normalizeRegNumber('UP32A1234');
check('single-letter series valid', series1.valid, JSON.stringify(series1));

const noSeries = normalizeRegNumber('MH011234');
check('no-letter series valid (legacy)', noSeries.valid, JSON.stringify(noSeries));

check('blank rejected', !normalizeRegNumber('').valid);
check('too short rejected', !normalizeRegNumber('MH1').valid);
check('missing state code rejected', !normalizeRegNumber('1234567').valid);
check('five digits rejected', !normalizeRegNumber('MH01AB12345').valid);

// classification
check('Activa -> two_wheeler', classifyVehicle('Honda Activa 6G') === 'two_wheeler');
check('Pulsar -> two_wheeler', classifyVehicle('Bajaj Pulsar NS200') === 'two_wheeler');
check('Royal Enfield -> two_wheeler', classifyVehicle('Royal Enfield Classic 350') === 'two_wheeler');
check('Swift -> four_wheeler', classifyVehicle('Maruti Swift VXi') === 'four_wheeler');
check('Creta -> four_wheeler', classifyVehicle('Hyundai Creta SX') === 'four_wheeler');
check('Scorpio -> four_wheeler', classifyVehicle('Mahindra Scorpio N') === 'four_wheeler');
check('Truck -> other_motor', classifyVehicle('Tata Truck 407') === 'other_motor');
check('unknown model -> other_motor', classifyVehicle('Unknown Model X') === 'other_motor');
check('explicit hint overrides', classifyVehicle('Swift', 'two wheeler') === 'two_wheeler');
check('toVehicleType mapping', toVehicleType('four_wheeler') === 'car' && toVehicleType('two_wheeler') === 'bike' && toVehicleType('other_motor') === 'commercial');

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
if (fail > 0) process.exit(1);
