import type {
  AllowanceCharge,
  InvoiceLine,
  MonetaryTotals,
  TaxBreakdown,
  VatCategoryCode,
} from '../types/invoice.js';

/**
 * Exact integer-cent arithmetic for EN 16931 financial reconciliation.
 * Eliminates IEEE-754 floating-point drift across line totals, tax breakdowns, and grand totals.
 */

export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid numeric value: ${value}`);
  }
  const sign = value < 0 ? -1 : 1;
  return sign * Math.floor(Math.abs(value) + 0.5 + 1e-12);
}

/**
 * Parse a decimal string or number into exact integer cents.
 */
export function toCents(amount: number | string): number {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new Error(`Non-finite money amount: ${amount}`);
    }
    return roundHalfUp(amount * 100);
  }
  const trimmed = amount.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid decimal money string: "${amount}"`);
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = '0', fracPart = ''] = unsigned.split('.');
  const padded = (fracPart + '000000').slice(0, 6);
  const wholeCents = Number(intPart) * 100 + Number(padded.slice(0, 2));
  const remainderDigit = Number(padded.slice(2, 3));
  const rounded = remainderDigit >= 5 ? wholeCents + 1 : wholeCents;
  const signed = negative ? -rounded : rounded;
  return Object.is(signed, -0) ? 0 : signed;
}

/**
 * Format exact integer cents into fixed 2-decimal string (e.g. 1234 -> "12.34").
 */
export function centsToDecimal(cents: number): string {
  const safe = Math.trunc(cents);
  if (safe === 0) return '0.00';
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const euros = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${euros}.${String(rem).padStart(2, '0')}`;
}

/**
 * Format exact integer cents with German decimal comma (e.g. 1234 -> "12,34") for DATEV / DE PDFs.
 */
export function centsToGermanDecimal(cents: number): string {
  return centsToDecimal(cents).replace('.', ',');
}

/**
 * Format a unit price (up to 4 decimals, minimum 2 decimals) cleanly without trailing zeros beyond 2 decimals.
 */
export function formatPrice(price: number): string {
  if (!Number.isFinite(price)) {
    throw new Error(`Invalid price: ${price}`);
  }
  const fixed4 = price.toFixed(4);
  const trimmed = fixed4.replace(/(\.\d{2}\d*?)0+$/, '$1');
  return trimmed === '-0.00' ? '0.00' : trimmed;
}

/**
 * Format quantity cleanly (up to 4 decimals, omitting unnecessary trailing fractional zeros).
 */
export function formatQuantity(qty: number): string {
  if (!Number.isFinite(qty)) {
    throw new Error(`Invalid quantity: ${qty}`);
  }
  if (Number.isInteger(qty)) return String(qty);
  return qty.toFixed(4).replace(/\.?0+$/, '');
}

/**
 * Compute EN 16931 BT-131 LineTotalAmount in exact cents:
 * round2((netUnitPrice / priceBasisQuantity) * quantity - lineAllowances + lineCharges)
 */
export function computeLineTotalCents(line: {
  quantity: number;
  netUnitPrice: number;
  priceBasisQuantity?: number;
  allowancesCharges?: AllowanceCharge[];
}): number {
  const basisQty = line.priceBasisQuantity ?? 1;
  if (basisQty <= 0) {
    throw new Error(`priceBasisQuantity must be > 0, got ${basisQty}`);
  }
  const baseCents = roundHalfUp((line.netUnitPrice / basisQty) * line.quantity * 100);
  let adjustmentCents = 0;
  for (const ac of line.allowancesCharges ?? []) {
    adjustmentCents += ac.isCharge ? ac.amountCents : -ac.amountCents;
  }
  return baseCents + adjustmentCents;
}

/**
 * Compute VAT in exact cents from taxable basis cents and percentage rate (e.g. 19 -> 19%).
 */
export function computeVatCents(basisCents: number, ratePercent: number): number {
  if (ratePercent === 0 || basisCents === 0) return 0;
  return roundHalfUp((basisCents * ratePercent) / 100);
}

export interface ExemptionMetadata {
  reason: string;
  reasonCode: string;
}

export function getDefaultExemptionMetadata(
  category: VatCategoryCode,
  language: 'de' | 'fr' | 'en' = 'de',
): ExemptionMetadata | undefined {
  switch (category) {
    case 'AE':
      return {
        reasonCode: 'VATEX-EU-AE',
        reason:
          language === 'fr'
            ? 'Autoliquidation de la TVA par le preneur (Art. 196 Directive 2006/112/CE)'
            : language === 'en'
              ? 'Reverse charge: VAT liability shifted to the recipient (Art. 196 Council Directive 2006/112/EC)'
              : 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge gemäß § 13b UStG / Art. 196 MwStSystRL)',
      };
    case 'K':
      return {
        reasonCode: 'VATEX-EU-IC',
        reason:
          language === 'fr'
            ? 'Livraison intracommunautaire exonérée de TVA (Art. 138 Directive 2006/112/CE)'
            : language === 'en'
              ? 'VAT-exempt intra-Community supply of goods (Art. 138 Council Directive 2006/112/EC)'
              : 'Steuerfreie innergemeinschaftliche Lieferung gemäß § 4 Nr. 1b i.V.m. § 6a UStG (Art. 138 MwStSystRL)',
      };
    case 'G':
      return {
        reasonCode: 'VATEX-EU-G',
        reason:
          language === 'fr'
            ? 'Exportation hors Union européenne exonérée de TVA (Art. 146 Directive 2006/112/CE)'
            : language === 'en'
              ? 'Tax-exempt export outside the European Union (Art. 146 Council Directive 2006/112/EC)'
              : 'Steuerfreie Ausfuhrlieferung in das Drittland gemäß § 4 Nr. 1a i.V.m. § 6 UStG',
      };
    case 'E':
      return {
        reasonCode: 'VATEX-EU-132',
        reason:
          language === 'fr'
            ? 'TVA non applicable, art. 293 B du CGI (exonération légale)'
            : language === 'en'
              ? 'VAT exempt under statutory small business / VAT exemption provision'
              : 'Kein Ausweis von Umsatzsteuer gemäß § 19 UStG (Kleinunternehmerregelung)',
      };
    case 'O':
      return {
        reasonCode: 'VATEX-EU-O',
        reason:
          language === 'fr'
            ? 'Hors champ d’application de la TVA'
            : language === 'en'
              ? 'Not subject to VAT'
              : 'Nicht steuerbarer Umsatz',
      };
    default:
      return undefined;
  }
}

/**
 * Calculate EN 16931 BG-23 tax breakdowns and BG-22 monetary totals with exact integer-cent fidelity.
 * Guarantees BR-CO-10 through BR-CO-18 mathematically.
 */
export function calculateInvoiceTotals(params: {
  lines: InvoiceLine[];
  documentAllowances?: AllowanceCharge[];
  documentCharges?: AllowanceCharge[];
  prepaidCents?: number;
  roundingCents?: number;
  language?: 'de' | 'fr' | 'en';
  exemptionOverrides?: Partial<Record<VatCategoryCode, ExemptionMetadata>>;
}): { taxBreakdowns: TaxBreakdown[]; totals: MonetaryTotals } {
  const {
    lines,
    documentAllowances = [],
    documentCharges = [],
    prepaidCents = 0,
    roundingCents = 0,
    language = 'de',
    exemptionOverrides = {},
  } = params;

  const lineTotalCents = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
  const allowanceTotalCents = documentAllowances.reduce(
    (sum, a) => sum + a.amountCents,
    0,
  );
  const chargeTotalCents = documentCharges.reduce((sum, c) => sum + c.amountCents, 0);
  const taxBasisTotalCents = lineTotalCents - allowanceTotalCents + chargeTotalCents;

  // Group taxable bases by (categoryCode, ratePercent)
  const bucketMap = new Map<
    string,
    { categoryCode: VatCategoryCode; ratePercent: number; basisCents: number }
  >();

  const addBucket = (
    categoryCode: VatCategoryCode,
    ratePercent: number,
    deltaCents: number,
  ) => {
    const normRate = categoryCode === 'S' ? Number(ratePercent.toFixed(2)) : 0;
    const key = `${categoryCode}:${normRate.toFixed(2)}`;
    const existing = bucketMap.get(key);
    if (existing) {
      existing.basisCents += deltaCents;
    } else {
      bucketMap.set(key, {
        categoryCode,
        ratePercent: normRate,
        basisCents: deltaCents,
      });
    }
  };

  for (const line of lines) {
    addBucket(line.vatCategoryCode, line.vatRatePercent, line.lineTotalCents);
  }
  for (const charge of documentCharges) {
    addBucket(
      charge.vatCategoryCode ?? 'S',
      charge.vatRatePercent ?? 0,
      charge.amountCents,
    );
  }
  for (const allowance of documentAllowances) {
    addBucket(
      allowance.vatCategoryCode ?? 'S',
      allowance.vatRatePercent ?? 0,
      -allowance.amountCents,
    );
  }

  // Sort deterministically: highest rate first, then categoryCode alphabetically
  const sortedBuckets = Array.from(bucketMap.values()).sort((a, b) => {
    if (b.ratePercent !== a.ratePercent) return b.ratePercent - a.ratePercent;
    return a.categoryCode.localeCompare(b.categoryCode);
  });

  const taxBreakdowns: TaxBreakdown[] = sortedBuckets.map((b) => {
    const taxCents = computeVatCents(b.basisCents, b.ratePercent);
    const exemption =
      exemptionOverrides[b.categoryCode] ??
      getDefaultExemptionMetadata(b.categoryCode, language);
    return {
      categoryCode: b.categoryCode,
      ratePercent: b.ratePercent,
      basisCents: b.basisCents,
      taxCents,
      ...(exemption
        ? {
            exemptionReason: exemption.reason,
            exemptionReasonCode: exemption.reasonCode,
          }
        : {}),
    };
  });

  const taxTotalCents = taxBreakdowns.reduce((sum, tb) => sum + tb.taxCents, 0);
  const grandTotalCents = taxBasisTotalCents + taxTotalCents;
  const duePayableCents = grandTotalCents - prepaidCents + roundingCents;

  return {
    taxBreakdowns,
    totals: {
      lineTotalCents,
      allowanceTotalCents,
      chargeTotalCents,
      taxBasisTotalCents,
      taxTotalCents,
      grandTotalCents,
      prepaidCents,
      roundingCents,
      duePayableCents,
    },
  };
}
