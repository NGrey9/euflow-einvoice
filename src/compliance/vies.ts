import type { TaxRegime, VatCategoryCode } from '../types/invoice.js';
import { getDefaultExemptionMetadata } from '../einvoice/money.js';

/**
 * Official EU-27 Member State VAT ID formats (European Commission VIES spec)
 * Plus Northern Ireland (XI) under the Windsor Framework EU Goods Protocol.
 */
export const EU_COUNTRY_CODES = new Set<string>([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'EL',
  'GR', // ISO 3166 code for Greece (VIES uses EL)
  'ES',
  'FI',
  'FR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
]);

export const EU_VAT_PATTERNS: Record<string, RegExp> = {
  AT: /^ATU\d{8}$/,
  BE: /^BE[01]\d{9}$/,
  BG: /^BG\d{9,10}$/,
  CY: /^CY\d{8}[A-Z]$/,
  CZ: /^CZ\d{8,10}$/,
  DE: /^DE\d{9}$/,
  DK: /^DK\d{8}$/,
  EE: /^EE\d{9}$/,
  EL: /^EL\d{9}$/,
  ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^FI\d{8}$/,
  FR: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/,
  HR: /^HR\d{11}$/,
  HU: /^HU\d{8}$/,
  IE: /^IE(\d{7}[A-W]{1,2}|\d[A-Z+*]\d{5}[A-W])$/,
  IT: /^IT\d{11}$/,
  LT: /^LT(\d{9}|\d{12})$/,
  LU: /^LU\d{8}$/,
  LV: /^LV\d{11}$/,
  MT: /^MT\d{8}$/,
  NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/,
  PT: /^PT\d{9}$/,
  RO: /^RO\d{2,10}$/,
  SE: /^SE\d{12}$/,
  SI: /^SI\d{8}$/,
  SK: /^SK\d{10}$/,
  XI: /^XI(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
};

/** Standard EU VAT rates (%) by ISO 3166-1 alpha-2 country code (2026) */
export const EU_STANDARD_VAT_RATES: Record<string, number> = {
  AT: 20,
  BE: 21,
  BG: 20,
  CY: 19,
  CZ: 21,
  DE: 19,
  DK: 25,
  EE: 24,
  EL: 24,
  GR: 24,
  ES: 21,
  FI: 25.5,
  FR: 20,
  HR: 25,
  HU: 27,
  IE: 23,
  IT: 22,
  LT: 21,
  LU: 17,
  LV: 21,
  MT: 18,
  NL: 21,
  PL: 23,
  PT: 23,
  RO: 21,
  SE: 25,
  SI: 22,
  SK: 23,
};

export interface VatFormatValidation {
  normalizedVatId: string;
  viesCountryCode: string;
  isoCountryCode: string;
  vatNumber: string;
  formatValid: boolean;
  reason?: string;
}

/**
 * Normalize and validate format of an EU VAT ID across all 27 member states (+ XI).
 * Handles GR -> EL normalization required by the European Commission VIES API.
 */
export function validateEuVatFormat(rawVatId: string): VatFormatValidation {
  const cleaned = rawVatId.replace(/[\s.\-/]+/g, '').toUpperCase();
  if (cleaned.length < 4) {
    return {
      normalizedVatId: cleaned,
      viesCountryCode: '',
      isoCountryCode: '',
      vatNumber: '',
      formatValid: false,
      reason: 'VAT ID is too short',
    };
  }

  let prefix = cleaned.slice(0, 2);
  let numberPart = cleaned.slice(2);

  // Normalize ISO Greece prefix GR -> VIES EL
  if (prefix === 'GR') {
    prefix = 'EL';
  }

  const normalizedVatId = `${prefix}${numberPart}`;
  const isoCountryCode = prefix === 'EL' ? 'GR' : prefix;
  const pattern = EU_VAT_PATTERNS[prefix];

  if (!pattern) {
    return {
      normalizedVatId,
      viesCountryCode: prefix,
      isoCountryCode,
      vatNumber: numberPart,
      formatValid: false,
      reason: `Unsupported or non-EU VAT country prefix "${prefix}"`,
    };
  }

  const formatValid = pattern.test(normalizedVatId);
  return {
    normalizedVatId,
    viesCountryCode: prefix,
    isoCountryCode,
    vatNumber: numberPart,
    formatValid,
    ...(formatValid
      ? {}
      : {
          reason: `VAT ID "${normalizedVatId}" does not match official ${prefix} format`,
        }),
  };
}

export function isEuCountry(countryCode: string): boolean {
  return EU_COUNTRY_CODES.has(countryCode.trim().toUpperCase());
}

export function normalizeIsoCountry(countryCode: string): string {
  const up = countryCode.trim().toUpperCase();
  return up === 'EL' ? 'GR' : up;
}

export type ViesStatus =
  | 'VALID'
  | 'INVALID'
  | 'FORMAT_INVALID'
  | 'UNAVAILABLE_FALLBACK';

export interface ViesVerificationResult {
  vatId: string;
  countryCode: string;
  vatNumber: string;
  formatValid: boolean;
  viesValid: boolean;
  status: ViesStatus;
  source: 'VIES_REST' | 'VIES_SOAP' | 'CACHE' | 'FORMAT_ONLY' | 'FALLBACK';
  traderName?: string;
  traderAddress?: string;
  requestIdentifier?: string;
  checkedAt: string;
  warning?: string;
}

export interface ViesCacheStore {
  get(vatId: string): ViesVerificationResult | undefined;
  set(vatId: string, result: ViesVerificationResult, ttlMs: number): void;
}

export class InMemoryViesCache implements ViesCacheStore {
  private readonly entries = new Map<
    string,
    { expiresAt: number; value: ViesVerificationResult }
  >();

  get(vatId: string): ViesVerificationResult | undefined {
    const entry = this.entries.get(vatId);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(vatId);
      return undefined;
    }
    return { ...entry.value, source: 'CACHE' };
  }

  set(vatId: string, result: ViesVerificationResult, ttlMs: number): void {
    this.entries.set(vatId, {
      expiresAt: Date.now() + ttlMs,
      value: result,
    });
  }

  clear(): void {
    this.entries.clear();
  }
}

export type ViesFetchFn = typeof fetch;

export interface ViesClientOptions {
  timeoutMs?: number;
  cacheTtlMs?: number;
  liveEnabled?: boolean;
  cache?: ViesCacheStore;
  fetchFn?: ViesFetchFn;
  restEndpoint?: string;
  soapEndpoint?: string;
}

const DEFAULT_VIES_REST_URL =
  'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number';
const DEFAULT_VIES_SOAP_URL =
  'https://ec.europa.eu/taxation_customs/vies/services/checkVatService';

function escapeSoapValue(val: string): string {
  return val.replace(/[<>&'"]/g, '');
}

function parseSoapTag(xml: string, tagName: string): string | undefined {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'i',
  );
  const match = regex.exec(xml);
  return match?.[1]?.trim();
}

export class EuViesValidator {
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly liveEnabled: boolean;
  private readonly cache: ViesCacheStore;
  private readonly fetchFn: ViesFetchFn;
  private readonly restEndpoint: string;
  private readonly soapEndpoint: string;

  constructor(options: ViesClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.cacheTtlMs = options.cacheTtlMs ?? 24 * 60 * 60 * 1000;
    this.liveEnabled = options.liveEnabled ?? true;
    this.cache = options.cache ?? new InMemoryViesCache();
    this.fetchFn = options.fetchFn ?? fetch;
    this.restEndpoint = options.restEndpoint ?? DEFAULT_VIES_REST_URL;
    this.soapEndpoint = options.soapEndpoint ?? DEFAULT_VIES_SOAP_URL;
  }

  async verifyVatId(rawVatId: string): Promise<ViesVerificationResult> {
    const checkedAt = new Date().toISOString();
    const fmt = validateEuVatFormat(rawVatId);
    if (!fmt.formatValid) {
      return {
        vatId: fmt.normalizedVatId,
        countryCode: fmt.viesCountryCode,
        vatNumber: fmt.vatNumber,
        formatValid: false,
        viesValid: false,
        status: 'FORMAT_INVALID',
        source: 'FORMAT_ONLY',
        checkedAt,
        warning: fmt.reason,
      };
    }

    const cached = this.cache.get(fmt.normalizedVatId);
    if (cached) {
      return cached;
    }

    if (!this.liveEnabled) {
      return {
        vatId: fmt.normalizedVatId,
        countryCode: fmt.viesCountryCode,
        vatNumber: fmt.vatNumber,
        formatValid: true,
        viesValid: false,
        status: 'UNAVAILABLE_FALLBACK',
        source: 'FALLBACK',
        checkedAt,
        warning:
          'Live VIES lookup disabled; VAT format passed but Reverse Charge requires live VIES confirmation.',
      };
    }

    // Attempt 1: Official EC VIES REST API
    try {
      const restResult = await this.queryViesRest(
        fmt.viesCountryCode,
        fmt.vatNumber,
        fmt.normalizedVatId,
      );
      if (restResult) {
        this.cache.set(fmt.normalizedVatId, restResult, this.cacheTtlMs);
        return restResult;
      }
    } catch {
      // Fall through to official EC VIES SOAP fallback
    }

    // Attempt 2: Official EC VIES SOAP API fallback
    try {
      const soapResult = await this.queryViesSoap(
        fmt.viesCountryCode,
        fmt.vatNumber,
        fmt.normalizedVatId,
      );
      if (soapResult) {
        this.cache.set(fmt.normalizedVatId, soapResult, this.cacheTtlMs);
        return soapResult;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        vatId: fmt.normalizedVatId,
        countryCode: fmt.viesCountryCode,
        vatNumber: fmt.vatNumber,
        formatValid: true,
        viesValid: false,
        status: 'UNAVAILABLE_FALLBACK',
        source: 'FALLBACK',
        checkedAt,
        warning: `VIES REST & SOAP unavailable (${message}). Format valid; keeping standard VAT as safe compliance fallback.`,
      };
    }

    return {
      vatId: fmt.normalizedVatId,
      countryCode: fmt.viesCountryCode,
      vatNumber: fmt.vatNumber,
      formatValid: true,
      viesValid: false,
      status: 'UNAVAILABLE_FALLBACK',
      source: 'FALLBACK',
      checkedAt,
      warning:
        'VIES service returned transient member-state unavailability; safe compliance fallback applied.',
    };
  }

  private async queryViesRest(
    countryCode: string,
    vatNumber: string,
    normalizedVatId: string,
  ): Promise<ViesVerificationResult | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchFn(this.restEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ countryCode, vatNumber }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`VIES REST HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        valid?: boolean;
        name?: string;
        address?: string;
        requestIdentifier?: string;
        actionSucceed?: boolean;
        errorWrappers?: Array<{ error?: string }>;
      };

      if (data.actionSucceed === false || (data.errorWrappers?.length ?? 0) > 0) {
        const errCode = data.errorWrappers?.[0]?.error ?? 'MS_UNAVAILABLE';
        if (errCode === 'INVALID_INPUT') {
          return {
            vatId: normalizedVatId,
            countryCode,
            vatNumber,
            formatValid: true,
            viesValid: false,
            status: 'INVALID',
            source: 'VIES_REST',
            checkedAt: new Date().toISOString(),
          };
        }
        return undefined; // Trigger SOAP fallback / unavailable fallback
      }

      const isValid = Boolean(data.valid);
      return {
        vatId: normalizedVatId,
        countryCode,
        vatNumber,
        formatValid: true,
        viesValid: isValid,
        status: isValid ? 'VALID' : 'INVALID',
        source: 'VIES_REST',
        traderName: data.name && data.name !== '---' ? data.name : undefined,
        traderAddress: data.address && data.address !== '---' ? data.address : undefined,
        requestIdentifier: data.requestIdentifier || undefined,
        checkedAt: new Date().toISOString(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async queryViesSoap(
    countryCode: string,
    vatNumber: string,
    normalizedVatId: string,
  ): Promise<ViesVerificationResult | undefined> {
    const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:ec.europa.eu:taxud:vies:services:checkVat:types">
  <soapenv:Header/>
  <soapenv:Body>
    <urn:checkVat>
      <urn:countryCode>${escapeSoapValue(countryCode)}</urn:countryCode>
      <urn:vatNumber>${escapeSoapValue(vatNumber)}</urn:vatNumber>
    </urn:checkVat>
  </soapenv:Body>
</soapenv:Envelope>`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchFn(this.soapEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          SOAPAction: '""',
        },
        body: envelope,
        signal: controller.signal,
      });

      const body = await response.text();
      if (!response.ok || /Fault/i.test(body)) {
        const fault = parseSoapTag(body, 'faultstring') ?? `HTTP ${response.status}`;
        throw new Error(`VIES SOAP fault: ${fault}`);
      }

      const validStr = parseSoapTag(body, 'valid');
      if (validStr !== 'true' && validStr !== 'false') {
        return undefined;
      }

      const isValid = validStr === 'true';
      const traderName = parseSoapTag(body, 'name');
      const traderAddress = parseSoapTag(body, 'address');

      return {
        vatId: normalizedVatId,
        countryCode,
        vatNumber,
        formatValid: true,
        viesValid: isValid,
        status: isValid ? 'VALID' : 'INVALID',
        source: 'VIES_SOAP',
        traderName: traderName && traderName !== '---' ? traderName : undefined,
        traderAddress:
          traderAddress && traderAddress !== '---' ? traderAddress : undefined,
        checkedAt: new Date().toISOString(),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export interface EuTaxDecisionInput {
  sellerCountryCode: string;
  buyerCountryCode: string;
  buyerVatId?: string;
  viesResult?: ViesVerificationResult;
  supplyType?: 'SERVICES' | 'GOODS';
  isSmallBusinessExempt?: boolean;
  domesticStandardRate?: number;
  language?: 'de' | 'fr' | 'en';
}

export interface EuTaxDecision {
  taxRegime: TaxRegime;
  vatCategoryCode: VatCategoryCode;
  vatRatePercent: number;
  reverseChargeApplied: boolean;
  exemptionReason?: string;
  exemptionReasonCode?: string;
  explanation: string;
}

/**
 * Automated EU VAT & Cross-Border B2B Reverse Charge Decision Engine.
 * Complies with EU VAT Directive 2006/112/EC (Art. 138, Art. 146, Art. 196) & German UStG (§ 4, § 6a, § 13b, § 19).
 */
export function determineEuTaxTreatment(input: EuTaxDecisionInput): EuTaxDecision {
  const sellerCountry = normalizeIsoCountry(input.sellerCountryCode);
  const buyerCountry = normalizeIsoCountry(input.buyerCountryCode);
  const lang = input.language ?? 'de';
  const domesticRate =
    input.domesticStandardRate ?? EU_STANDARD_VAT_RATES[sellerCountry] ?? 19;

  // 1. German § 19 UStG Kleinunternehmer / VAT-Exempt seller
  if (input.isSmallBusinessExempt) {
    const meta = getDefaultExemptionMetadata('E', lang);
    return {
      taxRegime: 'EXEMPT',
      vatCategoryCode: 'E',
      vatRatePercent: 0,
      reverseChargeApplied: false,
      exemptionReason: meta?.reason,
      exemptionReasonCode: meta?.reasonCode,
      explanation: 'Seller operates under statutory VAT exemption (§ 19 UStG / Exempt).',
    };
  }

  // 2. Third-country Export (Buyer outside EU-27)
  if (!isEuCountry(buyerCountry)) {
    const meta = getDefaultExemptionMetadata('G', lang);
    return {
      taxRegime: 'EXPORT',
      vatCategoryCode: 'G',
      vatRatePercent: 0,
      reverseChargeApplied: false,
      exemptionReason: meta?.reason,
      exemptionReasonCode: meta?.reasonCode,
      explanation: `Export outside EU (${sellerCountry} -> ${buyerCountry}): 0% VAT (Category G).`,
    };
  }

  // 3. Cross-border Intra-EU B2B with verified EU VAT ID (buyerCountry !== sellerCountry)
  if (
    isEuCountry(sellerCountry) &&
    sellerCountry !== buyerCountry &&
    input.buyerVatId &&
    input.viesResult?.viesValid
  ) {
    // Verify the VAT ID country prefix matches the buyer's EU member state
    const vatIsoCountry = normalizeIsoCountry(input.viesResult.countryCode);
    if (vatIsoCountry === buyerCountry) {
      const supplyType = input.supplyType ?? 'SERVICES';
      if (supplyType === 'GOODS') {
        const meta = getDefaultExemptionMetadata('K', lang);
        return {
          taxRegime: 'INTRA_COMMUNITY',
          vatCategoryCode: 'K',
          vatRatePercent: 0,
          reverseChargeApplied: true,
          exemptionReason: meta?.reason,
          exemptionReasonCode: meta?.reasonCode,
          explanation: `Verified EU B2B Intra-Community Supply (${sellerCountry} -> ${buyerCountry}, VAT ${input.viesResult.vatId}): 0% VAT (Category K).`,
        };
      }
      const meta = getDefaultExemptionMetadata('AE', lang);
      return {
        taxRegime: 'REVERSE_CHARGE',
        vatCategoryCode: 'AE',
        vatRatePercent: 0,
        reverseChargeApplied: true,
        exemptionReason: meta?.reason,
        exemptionReasonCode: meta?.reasonCode,
        explanation: `Verified EU B2B Cross-Border Reverse Charge (${sellerCountry} -> ${buyerCountry}, VAT ${input.viesResult.vatId}): 0% VAT (Category AE).`,
      };
    }
  }

  // 4. Domestic transaction or EU B2C / unverified VAT ID -> Standard VAT
  return {
    taxRegime: 'DOMESTIC',
    vatCategoryCode: 'S',
    vatRatePercent: domesticRate,
    reverseChargeApplied: false,
    explanation:
      sellerCountry === buyerCountry
        ? `Domestic supply in ${sellerCountry}: Standard VAT ${domesticRate}% (Category S).`
        : `Cross-border EU supply without verified buyer VAT ID (${sellerCountry} -> ${buyerCountry}): Standard VAT ${domesticRate}% applied safely.`,
  };
}
