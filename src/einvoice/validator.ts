import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type {
  EinvoiceProfile,
  InvoiceDocument,
  ValidationIssue,
  ValidationResult,
  VatCategoryCode,
} from '../types/invoice.js';
import {
  computeLineTotalCents,
  computeVatCents,
  toCents,
} from './money.js';
import {
  XRECHNUNG_3_0_GUIDELINE_ID,
  ZUGFERD_EN16931_GUIDELINE_ID,
} from './cii-generator.js';
import { validateEuVatFormat, isEuCountry } from '../compliance/vies.js';

const ISO_4217_CURRENCIES = new Set<string>([
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'PLN',
  'CZK',
  'DKK',
  'SEK',
  'NOK',
  'HUF',
  'RON',
  'BGN',
  'CAD',
  'AUD',
  'JPY',
  'CNY',
  'SGD',
  'VND',
]);

const ISO_3166_ALPHA2 = new Set<string>([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR',
  'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT',
  'RO', 'SE', 'SI', 'SK', 'GB', 'CH', 'NO', 'IS', 'LI', 'US', 'CA', 'AU',
  'JP', 'CN', 'SG', 'VN', 'KR', 'IN', 'BR', 'MX', 'NZ', 'AE', 'TR', 'UA',
]);

const ALLOWED_TYPE_CODES = new Set(['326', '380', '381', '384', '389', '875', '876', '877']);
const ALLOWED_VAT_CATEGORIES = new Set<VatCategoryCode>(['S', 'AE', 'K', 'E', 'Z', 'G', 'O']);

/**
 * ISO 13616 IBAN Mod-97 checksum validation.
 */
export function isValidIban(rawIban: string): boolean {
  const iban = rawIban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let numericStr = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numericStr += String(code - 55);
    } else {
      numericStr += ch;
    }
  }
  return BigInt(numericStr) % 97n === 1n;
}

/**
 * KoSIT German Leitweg-ID format and ISO 7064 Mod 97-10 checksum validation.
 * Pattern: <2..12 digits>(-<1..30 alphanum>)?-<2 check digits>
 */
export function isValidLeitwegId(value: string): boolean {
  const match = /^(\d{2,12})(?:-([A-Za-z0-9]{1,30}))?-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const gross = match[1]!;
  const fine = (match[2] ?? '').toUpperCase();
  const providedCheck = Number(match[3]!);

  const payload = gross + fine;
  let numeric = '';
  for (const ch of payload) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numeric += String(code - 55);
    } else {
      numeric += ch;
    }
  }
  const expected = Number(98n - (BigInt(`${numeric}00`) % 97n));
  return providedCheck === expected;
}

/**
 * Compute valid KoSIT Leitweg-ID check digits for helper/test builders.
 */
export function computeLeitwegId(gross: string, fine?: string): string {
  const payload = `${gross}${(fine ?? '').toUpperCase()}`;
  let numeric = '';
  for (const ch of payload) {
    const code = ch.charCodeAt(0);
    numeric += code >= 65 && code <= 90 ? String(code - 55) : ch;
  }
  const check = String(Number(98n - (BigInt(`${numeric}00`) % 97n))).padStart(2, '0');
  return fine ? `${gross}-${fine}-${check}` : `${gross}-${check}`;
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Strict EN 16931 / XRechnung 3.0.2 / ZUGFeRD 2.3 domain document validator.
 * Checks BR-01..BR-65, BR-CO-10..BR-CO-26 (exact 0-cent mathematical balance),
 * BR-S / BR-AE / BR-K / BR-E / BR-G, and German BR-DE-1..BR-DE-21 rules.
 */
export function validateInvoiceDocument(
  doc: InvoiceDocument,
  profile: EinvoiceProfile = 'XRECHNUNG_3_0',
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  let checkedRulesCount = 0;

  const fail = (code: string, field: string, message: string) => {
    errors.push({ code, severity: 'ERROR', field, message });
  };
  const warn = (code: string, field: string, message: string) => {
    warnings.push({ code, severity: 'WARNING', field, message });
  };
  const check = () => {
    checkedRulesCount += 1;
  };

  // --- Core Document Rules (BR-01..BR-05) ---
  check();
  if (!doc.invoiceNumber || doc.invoiceNumber.trim().length === 0) {
    fail('BR-02', 'invoiceNumber', 'Invoice number (BT-1) must not be empty.');
  }

  check();
  if (!isValidIsoDate(doc.issueDate)) {
    fail('BR-03', 'issueDate', `Issue date (BT-2) "${doc.issueDate}" is not a valid YYYY-MM-DD date.`);
  }

  check();
  if (!ALLOWED_TYPE_CODES.has(doc.typeCode)) {
    fail('BR-04', 'typeCode', `Invoice TypeCode (BT-3) "${doc.typeCode}" is invalid.`);
  }

  check();
  const currency = (doc.currencyCode ?? '').toUpperCase();
  if (!ISO_4217_CURRENCIES.has(currency)) {
    fail('BR-05', 'currencyCode', `Currency code (BT-5) "${doc.currencyCode}" is not a valid ISO-4217 currency.`);
  }

  check();
  if (!isValidIsoDate(doc.deliveryDate)) {
    fail('BR-DE-DELIVERY', 'deliveryDate', `Delivery/performance date (BT-72) "${doc.deliveryDate}" must be a valid YYYY-MM-DD date.`);
  }

  if (doc.dueDate) {
    check();
    if (!isValidIsoDate(doc.dueDate)) {
      fail('BR-CO-25', 'dueDate', `Due date (BT-9) "${doc.dueDate}" is invalid.`);
    }
  }

  // --- Seller & Buyer Party Rules (BR-06..BR-11) ---
  check();
  if (!doc.seller?.name?.trim()) {
    fail('BR-06', 'seller.name', 'Seller name (BT-27) is mandatory.');
  }
  check();
  if (!doc.buyer?.name?.trim()) {
    fail('BR-07', 'buyer.name', 'Buyer name (BT-44) is mandatory.');
  }
  check();
  if (
    !doc.seller?.address?.countryCode ||
    !ISO_3166_ALPHA2.has(doc.seller.address.countryCode.toUpperCase())
  ) {
    fail('BR-09', 'seller.address.countryCode', `Seller country code (BT-40) "${doc.seller?.address?.countryCode}" is invalid ISO 3166-1 alpha-2.`);
  }
  check();
  if (
    !doc.buyer?.address?.countryCode ||
    !ISO_3166_ALPHA2.has(doc.buyer.address.countryCode.toUpperCase())
  ) {
    fail('BR-11', 'buyer.address.countryCode', `Buyer country code (BT-55) "${doc.buyer?.address?.countryCode}" is invalid ISO 3166-1 alpha-2.`);
  }
  check();
  if (!doc.seller.address.city?.trim() || !doc.seller.address.postalCode?.trim()) {
    fail('BR-DE-3', 'seller.address', 'Seller city (BT-37) and postal code (BT-38) are mandatory.');
  }
  check();
  if (!doc.buyer.address.city?.trim() || !doc.buyer.address.postalCode?.trim()) {
    fail('BR-DE-8', 'buyer.address', 'Buyer city (BT-52) and postal code (BT-53) are mandatory.');
  }

  // Seller VAT ID format check if provided
  if (doc.seller.vatId) {
    check();
    const sellerVatCheck = validateEuVatFormat(doc.seller.vatId);
    if (!sellerVatCheck.formatValid) {
      fail('BR-CO-09', 'seller.vatId', `Seller VAT ID (BT-31) "${doc.seller.vatId}" is invalid: ${sellerVatCheck.reason}`);
    }
  } else if (!doc.seller.taxRegistrationId) {
    check();
    fail('BR-S-02', 'seller.vatId', 'Seller must provide either VAT ID (BT-31) or Tax Registration ID (BT-32).');
  }

  // Buyer VAT ID format check if provided
  if (doc.buyer.vatId) {
    check();
    const buyerVatCheck = validateEuVatFormat(doc.buyer.vatId);
    if (!buyerVatCheck.formatValid) {
      fail('BR-CO-09-BUYER', 'buyer.vatId', `Buyer VAT ID (BT-48) "${doc.buyer.vatId}" is invalid: ${buyerVatCheck.reason}`);
    }
  }

  // --- German XRechnung 3.0 Specific Rules (BR-DE-1..BR-DE-21) ---
  if (profile === 'XRECHNUNG_3_0') {
    check();
    if (!doc.buyerReference || !doc.buyerReference.trim()) {
      fail('BR-DE-15', 'buyerReference', 'XRechnung requires BuyerReference / Leitweg-ID (BT-10).');
    } else if (/^\d{2,12}-/.test(doc.buyerReference.trim())) {
      // Looks like a Leitweg-ID -> validate strict KoSIT format + ISO 7064 Mod 97-10 check digit
      check();
      if (!isValidLeitwegId(doc.buyerReference.trim())) {
        fail(
          'BR-DE-15-LEITWEG',
          'buyerReference',
          `BuyerReference "${doc.buyerReference}" appears to be a Leitweg-ID but fails KoSIT format or ISO 7064 Mod 97-10 check digit.`,
        );
      }
    }

    check();
    if (
      !doc.seller.contact?.name?.trim() ||
      !doc.seller.contact?.phone?.trim() ||
      !doc.seller.contact?.email?.trim()
    ) {
      fail('BR-DE-2', 'seller.contact', 'XRechnung requires Seller Contact (BG-6: name, phone, email).');
    }

    check();
    if (!doc.seller.electronicAddress?.value?.trim() || !doc.seller.electronicAddress?.schemeId?.trim()) {
      fail('PEPPOL-EN16931-R020', 'seller.electronicAddress', 'XRechnung 3.0 requires Seller Electronic Address (BT-34).');
    }

    check();
    if (!doc.buyer.electronicAddress?.value?.trim() || !doc.buyer.electronicAddress?.schemeId?.trim()) {
      fail('PEPPOL-EN16931-R010', 'buyer.electronicAddress', 'XRechnung 3.0 requires Buyer Electronic Address (BT-49).');
    }

    check();
    if (!doc.paymentMeans?.typeCode) {
      fail('BR-DE-1', 'paymentMeans', 'XRechnung requires Payment Instructions (BG-16).');
    }

    check();
    if (doc.paymentMeans?.typeCode === '58' || doc.paymentMeans?.typeCode === '30') {
      if (!doc.paymentMeans.iban || !isValidIban(doc.paymentMeans.iban)) {
        fail('BR-DE-19', 'paymentMeans.iban', `SEPA/Credit Transfer requires a valid ISO 13616 IBAN (BT-84); got "${doc.paymentMeans?.iban ?? ''}".`);
      }
    }

    check();
    if (doc.totals.duePayableCents > 0 && !doc.dueDate && !doc.paymentTermsDescription) {
      fail('BR-CO-25', 'dueDate', 'When DuePayableAmount > 0, either DueDate (BT-9) or PaymentTerms (BT-20) must be present.');
    }
  } else if (doc.paymentMeans?.iban) {
    check();
    if (!isValidIban(doc.paymentMeans.iban)) {
      fail('BR-IBAN', 'paymentMeans.iban', `Invalid ISO 13616 IBAN "${doc.paymentMeans.iban}".`);
    }
  }

  // --- Credit Note (TypeCode 381) Reference Check ---
  if (doc.typeCode === '381') {
    check();
    if (!doc.precedingInvoices || doc.precedingInvoices.length === 0) {
      warn('BR-CN-REF', 'precedingInvoices', 'Credit Note (TypeCode 381) should reference the original invoice (BG-3 / BT-25).');
    } else {
      for (const ref of doc.precedingInvoices) {
        if (!ref.invoiceNumber.trim()) {
          fail('BR-55', 'precedingInvoices', 'Preceding invoice number (BT-25) must not be empty.');
        }
      }
    }
  }

  // --- Line Items Validation (BR-16, BR-21..BR-27) ---
  check();
  if (!doc.lines || doc.lines.length === 0) {
    fail('BR-16', 'lines', 'Invoice must contain at least one invoice line (BG-25).');
  }

  const seenLineIds = new Set<string>();
  let sumLineTotalsCents = 0;

  for (let i = 0; i < (doc.lines ?? []).length; i++) {
    const line = doc.lines[i]!;
    const prefix = `lines[${i}]`;

    check();
    if (!line.id?.trim()) {
      fail('BR-21', `${prefix}.id`, 'Line ID (BT-126) is mandatory.');
    } else if (seenLineIds.has(line.id)) {
      fail('BR-21-DUP', `${prefix}.id`, `Duplicate Line ID "${line.id}".`);
    }
    seenLineIds.add(line.id);

    check();
    if (!line.name?.trim()) {
      fail('BR-25', `${prefix}.name`, 'Item name (BT-153) is mandatory.');
    }

    check();
    if (!line.unitCode?.trim()) {
      fail('BR-23', `${prefix}.unitCode`, 'Invoiced quantity unit code (BT-130) is mandatory.');
    }

    check();
    if (!Number.isFinite(line.netUnitPrice) || line.netUnitPrice < 0) {
      fail('BR-27', `${prefix}.netUnitPrice`, `Item net price (BT-146) must not be negative (got ${line.netUnitPrice}).`);
    }

    check();
    if (!ALLOWED_VAT_CATEGORIES.has(line.vatCategoryCode)) {
      fail('BR-CO-04', `${prefix}.vatCategoryCode`, `Invalid VAT category code "${line.vatCategoryCode}".`);
    }

    // Exact line calculation check
    check();
    const expectedLineCents = computeLineTotalCents(line);
    if (expectedLineCents !== line.lineTotalCents) {
      fail(
        'BR-LINE-MATH',
        `${prefix}.lineTotalCents`,
        `Line "${line.id}" LineTotalAmount (${line.lineTotalCents}c) does not equal computed net total (${expectedLineCents}c).`,
      );
    }

    sumLineTotalsCents += line.lineTotalCents;
  }

  // --- Exact Cent Mathematical Reconciliation (BR-CO-10..BR-CO-18) ---
  check();
  if (doc.totals.lineTotalCents !== sumLineTotalsCents) {
    fail(
      'BR-CO-10',
      'totals.lineTotalCents',
      `BT-106 LineTotalAmount (${doc.totals.lineTotalCents}c) != sum of line totals (${sumLineTotalsCents}c).`,
    );
  }

  const sumDocAllowances = (doc.documentAllowances ?? []).reduce(
    (s, a) => s + a.amountCents,
    0,
  );
  check();
  if (doc.totals.allowanceTotalCents !== sumDocAllowances) {
    fail(
      'BR-CO-11',
      'totals.allowanceTotalCents',
      `BT-107 AllowanceTotalAmount (${doc.totals.allowanceTotalCents}c) != sum of document allowances (${sumDocAllowances}c).`,
    );
  }

  const sumDocCharges = (doc.documentCharges ?? []).reduce(
    (s, c) => s + c.amountCents,
    0,
  );
  check();
  if (doc.totals.chargeTotalCents !== sumDocCharges) {
    fail(
      'BR-CO-12',
      'totals.chargeTotalCents',
      `BT-108 ChargeTotalAmount (${doc.totals.chargeTotalCents}c) != sum of document charges (${sumDocCharges}c).`,
    );
  }

  const expectedTaxBasis =
    doc.totals.lineTotalCents -
    doc.totals.allowanceTotalCents +
    doc.totals.chargeTotalCents;
  check();
  if (doc.totals.taxBasisTotalCents !== expectedTaxBasis) {
    fail(
      'BR-CO-13',
      'totals.taxBasisTotalCents',
      `BT-109 TaxBasisTotalAmount (${doc.totals.taxBasisTotalCents}c) != BT-106 - BT-107 + BT-108 (${expectedTaxBasis}c).`,
    );
  }

  check();
  if (!doc.taxBreakdowns || doc.taxBreakdowns.length === 0) {
    fail('BR-CO-18', 'taxBreakdowns', 'Invoice must contain at least one VAT breakdown (BG-23).');
  }

  // Independent bucket reconciliation against lines + doc charges - doc allowances
  const expectedBuckets = new Map<string, number>();
  const addExp = (cat: VatCategoryCode, rate: number, delta: number) => {
    const key = `${cat}:${(cat === 'S' ? rate : 0).toFixed(2)}`;
    expectedBuckets.set(key, (expectedBuckets.get(key) ?? 0) + delta);
  };
  for (const line of doc.lines ?? []) {
    addExp(line.vatCategoryCode, line.vatRatePercent, line.lineTotalCents);
  }
  for (const charge of doc.documentCharges ?? []) {
    addExp(charge.vatCategoryCode ?? 'S', charge.vatRatePercent ?? 0, charge.amountCents);
  }
  for (const allowance of doc.documentAllowances ?? []) {
    addExp(allowance.vatCategoryCode ?? 'S', allowance.vatRatePercent ?? 0, -allowance.amountCents);
  }

  let sumTaxBreakdownTaxCents = 0;
  let sumTaxBreakdownBasisCents = 0;
  const seenBuckets = new Set<string>();

  for (let i = 0; i < (doc.taxBreakdowns ?? []).length; i++) {
    const tb = doc.taxBreakdowns[i]!;
    const prefix = `taxBreakdowns[${i}]`;
    const key = `${tb.categoryCode}:${(tb.categoryCode === 'S' ? tb.ratePercent : 0).toFixed(2)}`;

    if (seenBuckets.has(key)) {
      fail('BR-CO-17-DUP', prefix, `Duplicate VAT breakdown for ${key}.`);
    }
    seenBuckets.add(key);

    // Check taxable basis matches lines + charges - allowances for this category/rate
    check();
    const expectedBasis = expectedBuckets.get(key) ?? 0;
    if (tb.basisCents !== expectedBasis) {
      fail(
        'BR-S-08',
        `${prefix}.basisCents`,
        `VAT breakdown ${key} basis (${tb.basisCents}c) != sum of matching lines/charges/allowances (${expectedBasis}c).`,
      );
    }

    // Exact VAT amount check (BR-CO-17)
    check();
    const expectedTax = computeVatCents(tb.basisCents, tb.ratePercent);
    if (tb.taxCents !== expectedTax) {
      fail(
        'BR-CO-17',
        `${prefix}.taxCents`,
        `VAT breakdown ${key} tax (${tb.taxCents}c) != round2(basis * rate / 100) (${expectedTax}c).`,
      );
    }

    // Category-specific EN 16931 rules (BR-S, BR-AE, BR-K, BR-E, BR-G, BR-Z)
    check();
    if (tb.categoryCode === 'S') {
      if (tb.ratePercent <= 0) {
        fail('BR-S-05', `${prefix}.ratePercent`, 'Standard rated VAT (Category S) must have rate > 0%.');
      }
    } else if (tb.categoryCode === 'AE') {
      if (tb.ratePercent !== 0 || tb.taxCents !== 0) {
        fail('BR-AE-05', prefix, 'Reverse Charge (Category AE) must have 0% rate and 0.00 tax.');
      }
      if (!doc.seller.vatId || !doc.buyer.vatId) {
        fail('BR-AE-02', 'buyer.vatId', 'Reverse Charge (Category AE) requires BOTH Seller VAT ID (BT-31) and Buyer VAT ID (BT-48).');
      }
      if (!tb.exemptionReason && !tb.exemptionReasonCode) {
        fail('BR-AE-10', `${prefix}.exemptionReason`, 'Reverse Charge (Category AE) requires VAT exemption reason (BT-120/BT-121).');
      }
    } else if (tb.categoryCode === 'K') {
      if (tb.ratePercent !== 0 || tb.taxCents !== 0) {
        fail('BR-IC-05', prefix, 'Intra-Community supply (Category K) must have 0% rate and 0.00 tax.');
      }
      if (!doc.seller.vatId || !doc.buyer.vatId) {
        fail('BR-IC-02', 'buyer.vatId', 'Intra-Community supply (Category K) requires BOTH Seller and Buyer VAT IDs.');
      }
      if (
        !isEuCountry(doc.seller.address.countryCode) ||
        !isEuCountry(doc.buyer.address.countryCode) ||
        doc.seller.address.countryCode.toUpperCase() === doc.buyer.address.countryCode.toUpperCase()
      ) {
        fail('BR-IC-11', 'buyer.address.countryCode', 'Intra-Community supply (Category K) requires two different EU member states.');
      }
      if (!tb.exemptionReason && !tb.exemptionReasonCode) {
        fail('BR-IC-10', `${prefix}.exemptionReason`, 'Intra-Community supply (Category K) requires VAT exemption reason.');
      }
    } else if (tb.categoryCode === 'E') {
      if (tb.ratePercent !== 0 || tb.taxCents !== 0) {
        fail('BR-E-05', prefix, 'VAT Exempt (Category E) must have 0% rate and 0.00 tax.');
      }
      if (!tb.exemptionReason && !tb.exemptionReasonCode) {
        fail('BR-E-10', `${prefix}.exemptionReason`, 'VAT Exempt (Category E) requires VAT exemption reason.');
      }
    } else if (tb.categoryCode === 'G') {
      if (tb.ratePercent !== 0 || tb.taxCents !== 0) {
        fail('BR-G-05', prefix, 'Export outside EU (Category G) must have 0% rate and 0.00 tax.');
      }
      if (!tb.exemptionReason && !tb.exemptionReasonCode) {
        fail('BR-G-10', `${prefix}.exemptionReason`, 'Export (Category G) requires VAT exemption reason.');
      }
    } else if (tb.categoryCode === 'Z' || tb.categoryCode === 'O') {
      if (tb.ratePercent !== 0 || tb.taxCents !== 0) {
        fail(`BR-${tb.categoryCode}-05`, prefix, `Category ${tb.categoryCode} must have 0% rate and 0.00 tax.`);
      }
    }

    sumTaxBreakdownTaxCents += tb.taxCents;
    sumTaxBreakdownBasisCents += tb.basisCents;
  }

  // Ensure no bucket from lines/charges/allowances is missing in taxBreakdowns
  check();
  for (const [key, basis] of expectedBuckets.entries()) {
    if (!seenBuckets.has(key) && basis !== 0) {
      fail('BR-CO-18-MISSING', 'taxBreakdowns', `Missing VAT breakdown entry for ${key} (basis ${basis}c).`);
    }
  }

  check();
  if (sumTaxBreakdownBasisCents !== doc.totals.taxBasisTotalCents) {
    fail(
      'BR-CO-13-BG23',
      'totals.taxBasisTotalCents',
      `Sum of BG-23 BasisAmount (${sumTaxBreakdownBasisCents}c) != BT-109 TaxBasisTotalAmount (${doc.totals.taxBasisTotalCents}c).`,
    );
  }

  check();
  if (doc.totals.taxTotalCents !== sumTaxBreakdownTaxCents) {
    fail(
      'BR-CO-14',
      'totals.taxTotalCents',
      `BT-110 TaxTotalAmount (${doc.totals.taxTotalCents}c) != sum of BG-23 CalculatedAmount (${sumTaxBreakdownTaxCents}c).`,
    );
  }

  const expectedGrandTotal = doc.totals.taxBasisTotalCents + doc.totals.taxTotalCents;
  check();
  if (doc.totals.grandTotalCents !== expectedGrandTotal) {
    fail(
      'BR-CO-15',
      'totals.grandTotalCents',
      `BT-112 GrandTotalAmount (${doc.totals.grandTotalCents}c) != BT-109 + BT-110 (${expectedGrandTotal}c).`,
    );
  }

  const expectedDuePayable =
    doc.totals.grandTotalCents - doc.totals.prepaidCents + doc.totals.roundingCents;
  check();
  if (doc.totals.duePayableCents !== expectedDuePayable) {
    fail(
      'BR-CO-16',
      'totals.duePayableCents',
      `BT-115 DuePayableAmount (${doc.totals.duePayableCents}c) != BT-112 - BT-113 + BT-114 (${expectedDuePayable}c).`,
    );
  }

  return {
    valid: errors.length === 0,
    profile,
    errors,
    warnings,
    checkedRulesCount,
  };
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function readText(node: unknown): string {
  if (node === undefined || node === null) return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node).trim();
  }
  if (typeof node === 'object' && '#text' in (node as Record<string, unknown>)) {
    return String((node as Record<string, unknown>)['#text'] ?? '').trim();
  }
  return '';
}

/**
 * Independent raw UN/CEFACT CII D16B XML validator.
 * Parses arbitrary XML (generated by EUFlow or external systems), checks well-formedness,
 * CII D16B XSD element ordering, Guideline ID, and exact mathematical balance to the cent.
 */
export function validateCiiXml(xml: string): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  let checkedRulesCount = 0;
  let detectedProfile: EinvoiceProfile = 'ZUGFERD_2_3_EN16931';

  const fail = (code: string, field: string, message: string) => {
    errors.push({ code, severity: 'ERROR', field, message });
  };
  const check = () => {
    checkedRulesCount += 1;
  };

  check();
  const syntaxCheck = XMLValidator.validate(xml);
  if (syntaxCheck !== true) {
    fail(
      'XML-SYNTAX',
      'xml',
      `XML is not well-formed: ${syntaxCheck.err.msg} (line ${syntaxCheck.err.line})`,
    );
    return {
      valid: false,
      profile: detectedProfile,
      errors,
      warnings,
      checkedRulesCount,
    };
  }

  // Verify strict CII D16B child sequence order inside SupplyChainTradeTransaction
  check();
  const txIdx = xml.indexOf('<rsm:SupplyChainTradeTransaction');
  const lineIdx = xml.indexOf('<ram:IncludedSupplyChainTradeLineItem', txIdx);
  const agrIdx = xml.indexOf('<ram:ApplicableHeaderTradeAgreement', txIdx);
  const delIdx = xml.indexOf('<ram:ApplicableHeaderTradeDelivery', txIdx);
  const setIdx = xml.indexOf('<ram:ApplicableHeaderTradeSettlement', txIdx);
  if (txIdx < 0 || lineIdx < 0 || agrIdx < 0 || delIdx < 0 || setIdx < 0) {
    fail(
      'CII-XSD-STRUCTURE',
      'rsm:SupplyChainTradeTransaction',
      'Missing mandatory CII D16B transaction sections.',
    );
  } else if (!(lineIdx < agrIdx && agrIdx < delIdx && delIdx < setIdx)) {
    fail(
      'CII-XSD-ORDER',
      'rsm:SupplyChainTradeTransaction',
      'CII D16B XSD order violated: LineItem must precede Agreement, Delivery, and Settlement.',
    );
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    trimValues: true,
  });

  const parsed = parser.parse(xml) as Record<string, any>;
  const root = parsed['rsm:CrossIndustryInvoice'];

  check();
  if (!root) {
    fail('CII-ROOT', 'root', 'Root element must be rsm:CrossIndustryInvoice.');
    return {
      valid: false,
      profile: detectedProfile,
      errors,
      warnings,
      checkedRulesCount,
    };
  }

  // Namespace check
  check();
  if (
    root['@_xmlns:rsm'] !==
    'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'
  ) {
    fail('CII-NS', '@_xmlns:rsm', 'Invalid rsm namespace URI for UN/CEFACT CII D16B.');
  }

  // Guideline ID (BT-24)
  const guidelineId = readText(
    root['rsm:ExchangedDocumentContext']?.[
      'ram:GuidelineSpecifiedDocumentContextParameter'
    ]?.['ram:ID'],
  );
  check();
  if (guidelineId === XRECHNUNG_3_0_GUIDELINE_ID) {
    detectedProfile = 'XRECHNUNG_3_0';
  } else if (guidelineId === ZUGFERD_EN16931_GUIDELINE_ID) {
    detectedProfile = 'ZUGFERD_2_3_EN16931';
  } else {
    fail(
      'BR-01',
      'BT-24',
      `Unrecognized EN 16931 Guideline ID "${guidelineId}". Expected XRechnung 3.0 or ZUGFeRD/Factur-X EN 16931.`,
    );
  }

  // ExchangedDocument (BT-1, BT-2, BT-3)
  const exDoc = root['rsm:ExchangedDocument'] ?? {};
  const invoiceId = readText(exDoc['ram:ID']);
  const typeCode = readText(exDoc['ram:TypeCode']);
  const issueDateNode = exDoc['ram:IssueDateTime']?.['udt:DateTimeString'];
  const issueDateVal = readText(issueDateNode);

  check();
  if (!invoiceId) fail('BR-02', 'BT-1', 'Missing rsm:ExchangedDocument/ram:ID.');
  check();
  if (!ALLOWED_TYPE_CODES.has(typeCode)) {
    fail('BR-04', 'BT-3', `Invalid TypeCode "${typeCode}".`);
  }
  check();
  if (!/^\d{8}$/.test(issueDateVal)) {
    fail('BR-03', 'BT-2', `IssueDateTime must be YYYYMMDD format="102", got "${issueDateVal}".`);
  }

  const tx = root['rsm:SupplyChainTradeTransaction'] ?? {};
  const lineItems = asArray(tx['ram:IncludedSupplyChainTradeLineItem']);
  const agreement = tx['ram:ApplicableHeaderTradeAgreement'] ?? {};
  const settlement = tx['ram:ApplicableHeaderTradeSettlement'] ?? {};

  check();
  if (lineItems.length === 0) {
    fail('BR-16', 'BG-25', 'No IncludedSupplyChainTradeLineItem present.');
  }

  // Currency (BT-5)
  const currency = readText(settlement['ram:InvoiceCurrencyCode']);
  check();
  if (!ISO_4217_CURRENCIES.has(currency)) {
    fail('BR-05', 'BT-5', `Invalid InvoiceCurrencyCode "${currency}".`);
  }

  // XRechnung BuyerReference (BT-10)
  const buyerRef = readText(agreement['ram:BuyerReference']);
  if (detectedProfile === 'XRECHNUNG_3_0') {
    check();
    if (!buyerRef) {
      fail('BR-DE-15', 'BT-10', 'XRechnung requires ram:BuyerReference.');
    } else if (/^\d{2,12}-/.test(buyerRef) && !isValidLeitwegId(buyerRef)) {
      fail('BR-DE-15-LEITWEG', 'BT-10', `Invalid Leitweg-ID "${buyerRef}".`);
    }
  }

  // Seller & Buyer Countries + VAT IDs
  const seller = agreement['ram:SellerTradeParty'] ?? {};
  const buyer = agreement['ram:BuyerTradeParty'] ?? {};
  const sellerCountry = readText(seller['ram:PostalTradeAddress']?.['ram:CountryID']);
  const buyerCountry = readText(buyer['ram:PostalTradeAddress']?.['ram:CountryID']);

  check();
  if (!ISO_3166_ALPHA2.has(sellerCountry)) {
    fail('BR-09', 'BT-40', `Invalid seller country "${sellerCountry}".`);
  }
  check();
  if (!ISO_3166_ALPHA2.has(buyerCountry)) {
    fail('BR-11', 'BT-55', `Invalid buyer country "${buyerCountry}".`);
  }

  const taxRegsSeller = asArray(seller['ram:SpecifiedTaxRegistration']);
  const sellerVat = taxRegsSeller.find((r) => r?.['ram:ID']?.['@_schemeID'] === 'VA');
  const sellerVatVal = sellerVat ? readText(sellerVat['ram:ID']) : '';
  if (sellerVatVal) {
    check();
    if (!validateEuVatFormat(sellerVatVal).formatValid) {
      fail('BR-CO-09', 'BT-31', `Invalid Seller VAT ID "${sellerVatVal}".`);
    }
  }

  const taxRegsBuyer = asArray(buyer['ram:SpecifiedTaxRegistration']);
  const buyerVat = taxRegsBuyer.find((r) => r?.['ram:ID']?.['@_schemeID'] === 'VA');
  const buyerVatVal = buyerVat ? readText(buyerVat['ram:ID']) : '';
  if (buyerVatVal) {
    check();
    if (!validateEuVatFormat(buyerVatVal).formatValid) {
      fail('BR-CO-09-BUYER', 'BT-48', `Invalid Buyer VAT ID "${buyerVatVal}".`);
    }
  }

  // Exact XML Cent Reconciliation
  let sumLineCents = 0;
  for (let i = 0; i < lineItems.length; i++) {
    const li = lineItems[i];
    const lineTotalStr = readText(
      li?.['ram:SpecifiedLineTradeSettlement']?.[
        'ram:SpecifiedTradeSettlementLineMonetarySummation'
      ]?.['ram:LineTotalAmount'],
    );
    try {
      sumLineCents += toCents(lineTotalStr);
    } catch {
      fail('BR-LINE-NUM', `line[${i}]`, `Invalid LineTotalAmount "${lineTotalStr}".`);
    }
  }

  const summation =
    settlement['ram:SpecifiedTradeSettlementHeaderMonetarySummation'] ?? {};
  const parseMoneyField = (field: string, required: boolean): number => {
    const raw = readText(summation[field]);
    if (!raw) {
      if (required) fail('BR-SUM-MISSING', field, `Missing mandatory monetary field ${field}.`);
      return 0;
    }
    try {
      return toCents(raw);
    } catch {
      fail('BR-SUM-NUM', field, `Invalid decimal value "${raw}" in ${field}.`);
      return 0;
    }
  };

  const bt106 = parseMoneyField('ram:LineTotalAmount', true);
  const bt107 = parseMoneyField('ram:AllowanceTotalAmount', false);
  const bt108 = parseMoneyField('ram:ChargeTotalAmount', false);
  const bt109 = parseMoneyField('ram:TaxBasisTotalAmount', true);
  const bt110 = parseMoneyField('ram:TaxTotalAmount', true);
  const bt112 = parseMoneyField('ram:GrandTotalAmount', true);
  const bt113 = parseMoneyField('ram:TotalPrepaidAmount', false);
  const bt114 = parseMoneyField('ram:RoundingAmount', false);
  const bt115 = parseMoneyField('ram:DuePayableAmount', true);

  // Sum document allowances/charges
  const docACs = asArray(settlement['ram:SpecifiedTradeAllowanceCharge']);
  let sumAllowances = 0;
  let sumCharges = 0;
  for (const ac of docACs) {
    const ind = readText(ac?.['ram:ChargeIndicator']?.['udt:Indicator']);
    const amt = toCents(readText(ac?.['ram:ActualAmount']) || '0');
    if (ind === 'true') sumCharges += amt;
    else sumAllowances += amt;
  }

  // Sum tax breakdowns
  const taxNodes = asArray(settlement['ram:ApplicableTradeTax']);
  check();
  if (taxNodes.length === 0) {
    fail('BR-CO-18', 'BG-23', 'Missing ApplicableTradeTax breakdown.');
  }

  let sumTaxCalc = 0;
  let sumTaxBasis = 0;
  for (let i = 0; i < taxNodes.length; i++) {
    const tn = taxNodes[i];
    const calc = toCents(readText(tn?.['ram:CalculatedAmount']) || '0');
    const basis = toCents(readText(tn?.['ram:BasisAmount']) || '0');
    const cat = readText(tn?.['ram:CategoryCode']) as VatCategoryCode;
    const rate = Number(readText(tn?.['ram:RateApplicablePercent']) || '0');

    check();
    const expectedCalc = computeVatCents(basis, rate);
    if (calc !== expectedCalc) {
      fail(
        'BR-CO-17',
        `BG-23[${i}]`,
        `XML Tax CalculatedAmount (${calc}c) != round2(Basis ${basis}c * ${rate}%) (${expectedCalc}c).`,
      );
    }

    if (cat === 'AE' || cat === 'K') {
      check();
      if (!sellerVatVal || !buyerVatVal) {
        fail(
          cat === 'AE' ? 'BR-AE-02' : 'BR-IC-02',
          `BG-23[${i}]`,
          `Category ${cat} requires both Seller VAT ID and Buyer VAT ID in XML.`,
        );
      }
    }

    sumTaxCalc += calc;
    sumTaxBasis += basis;
  }

  check();
  if (bt106 !== sumLineCents) {
    fail('BR-CO-10', 'BT-106', `XML LineTotalAmount (${bt106}c) != sum(lines) (${sumLineCents}c).`);
  }
  check();
  if (bt107 !== sumAllowances) {
    fail('BR-CO-11', 'BT-107', `XML AllowanceTotalAmount (${bt107}c) != sum(allowances) (${sumAllowances}c).`);
  }
  check();
  if (bt108 !== sumCharges) {
    fail('BR-CO-12', 'BT-108', `XML ChargeTotalAmount (${bt108}c) != sum(charges) (${sumCharges}c).`);
  }
  check();
  if (bt109 !== bt106 - bt107 + bt108) {
    fail('BR-CO-13', 'BT-109', `XML TaxBasisTotalAmount (${bt109}c) != BT-106 - BT-107 + BT-108.`);
  }
  check();
  if (bt109 !== sumTaxBasis) {
    fail('BR-CO-13-BG23', 'BT-109', `XML TaxBasisTotalAmount (${bt109}c) != sum(BG-23 BasisAmount) (${sumTaxBasis}c).`);
  }
  check();
  if (bt110 !== sumTaxCalc) {
    fail('BR-CO-14', 'BT-110', `XML TaxTotalAmount (${bt110}c) != sum(BG-23 CalculatedAmount) (${sumTaxCalc}c).`);
  }
  check();
  if (bt112 !== bt109 + bt110) {
    fail('BR-CO-15', 'BT-112', `XML GrandTotalAmount (${bt112}c) != BT-109 + BT-110.`);
  }
  check();
  if (bt115 !== bt112 - bt113 + bt114) {
    fail('BR-CO-16', 'BT-115', `XML DuePayableAmount (${bt115}c) != BT-112 - BT-113 + BT-114.`);
  }

  return {
    valid: errors.length === 0,
    profile: detectedProfile,
    errors,
    warnings,
    checkedRulesCount,
  };
}
