import { describe, expect, it, vi } from 'vitest';
import {
  EuViesValidator,
  InMemoryViesCache,
  determineEuTaxTreatment,
  validateEuVatFormat,
} from '../src/compliance/vies.js';

describe('EU-27 VIES VAT Validator & Cross-Border Reverse Charge Engine', () => {
  it('validates format patterns for all 27 EU member states (plus GR -> EL normalization)', () => {
    const validEuVats = [
      'ATU12345678',
      'BE0123456789',
      'BG123456789',
      'CY12345678L',
      'CZ12345678',
      'DE312456789',
      'DK12345678',
      'EE123456789',
      'EL123456789',
      'GR123456789', // normalized to EL
      'ESA12345678',
      'FI12345678',
      'FR40303265045',
      'HR12345678901',
      'HU12345678',
      'IE1234567T',
      'IT12345678901',
      'LT123456789',
      'LU12345678',
      'LV12345678901',
      'MT12345678',
      'NL123456789B01',
      'PL1234567890',
      'PT123456789',
      'RO12345678',
      'SE123456789012',
      'SI12345678',
      'SK1234567890',
    ];

    for (const vat of validEuVats) {
      const res = validateEuVatFormat(vat);
      expect(res.formatValid, `Expected ${vat} to be valid`).toBe(true);
    }

    expect(validateEuVatFormat('GR123456789').normalizedVatId).toBe('EL123456789');
    expect(validateEuVatFormat('DE12345').formatValid).toBe(false);
    expect(validateEuVatFormat('NL123456789A01').formatValid).toBe(false);
    expect(validateEuVatFormat('US123456789').formatValid).toBe(false);
  });

  it('calls VIES REST API, caches results, falls back to VIES SOAP when REST fails, and applies safe fallback when VIES is down', async () => {
    // 1. REST success + cache hit on 2nd call
    const restFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        valid: true,
        name: 'ATELIER LUMIERE SAS',
        address: '18 RUE DE RIVOLI, 75004 PARIS',
        requestIdentifier: 'WAPIAAAA12345',
        actionSucceed: true,
      }),
    })) as unknown as typeof fetch;

    const validator = new EuViesValidator({
      liveEnabled: true,
      cache: new InMemoryViesCache(),
      fetchFn: restFetch,
    });

    const first = await validator.verifyVatId('FR 40 303 265 045');
    expect(first.status).toBe('VALID');
    expect(first.viesValid).toBe(true);
    expect(first.source).toBe('VIES_REST');
    expect(first.traderName).toBe('ATELIER LUMIERE SAS');

    const second = await validator.verifyVatId('FR40303265045');
    expect(second.status).toBe('VALID');
    expect(second.source).toBe('CACHE');
    expect(restFetch).toHaveBeenCalledTimes(1);

    // 2. REST fails -> automatic VIES SOAP fallback succeeds
    const soapFallbackFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('rest-api')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => `<soap:Envelope><soap:Body><checkVatResponse>
          <valid>true</valid><name>DUTCH LOGISTICS BV</name><address>AMSTERDAM</address>
        </checkVatResponse></soap:Body></soap:Envelope>`,
      };
    }) as unknown as typeof fetch;

    const soapValidator = new EuViesValidator({
      liveEnabled: true,
      cache: new InMemoryViesCache(),
      fetchFn: soapFallbackFetch,
    });
    const soapRes = await soapValidator.verifyVatId('NL123456789B01');
    expect(soapRes.status).toBe('VALID');
    expect(soapRes.source).toBe('VIES_SOAP');
    expect(soapRes.traderName).toBe('DUTCH LOGISTICS BV');

    // 3. Both REST & SOAP unreachable -> safe UNAVAILABLE_FALLBACK (does NOT falsely grant Reverse Charge)
    const outageFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const outageValidator = new EuViesValidator({
      liveEnabled: true,
      cache: new InMemoryViesCache(),
      fetchFn: outageFetch,
    });
    const fallbackRes = await outageValidator.verifyVatId('FR40303265045');
    expect(fallbackRes.formatValid).toBe(true);
    expect(fallbackRes.viesValid).toBe(false);
    expect(fallbackRes.status).toBe('UNAVAILABLE_FALLBACK');
  });

  it('determines exact EU VAT treatment (Domestic S, Reverse Charge AE, Intra-Community K, Export G, Exempt E)', () => {
    const validFrVies = {
      vatId: 'FR40303265045',
      countryCode: 'FR',
      vatNumber: '40303265045',
      formatValid: true,
      viesValid: true,
      status: 'VALID' as const,
      source: 'VIES_REST' as const,
      checkedAt: new Date().toISOString(),
    };

    // DE -> FR B2B Services = Reverse Charge AE 0%
    const rc = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'FR',
      buyerVatId: 'FR40303265045',
      viesResult: validFrVies,
      supplyType: 'SERVICES',
    });
    expect(rc.taxRegime).toBe('REVERSE_CHARGE');
    expect(rc.vatCategoryCode).toBe('AE');
    expect(rc.vatRatePercent).toBe(0);
    expect(rc.exemptionReasonCode).toBe('VATEX-EU-AE');

    // DE -> FR B2B Goods = Intra-Community Supply K 0%
    const ic = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'FR',
      buyerVatId: 'FR40303265045',
      viesResult: validFrVies,
      supplyType: 'GOODS',
    });
    expect(ic.taxRegime).toBe('INTRA_COMMUNITY');
    expect(ic.vatCategoryCode).toBe('K');
    expect(ic.vatRatePercent).toBe(0);
    expect(ic.exemptionReasonCode).toBe('VATEX-EU-IC');

    // DE -> FR without verified VIES (outage fallback) -> Safe Standard VAT 19%
    const unverified = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'FR',
      buyerVatId: 'FR40303265045',
      viesResult: { ...validFrVies, viesValid: false, status: 'UNAVAILABLE_FALLBACK' },
    });
    expect(unverified.vatCategoryCode).toBe('S');
    expect(unverified.vatRatePercent).toBe(19);

    // DE -> DE domestic -> Standard VAT 19%
    const domestic = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'DE',
      buyerVatId: 'DE298765432',
    });
    expect(domestic.vatCategoryCode).toBe('S');
    expect(domestic.vatRatePercent).toBe(19);

    // DE -> CH Export -> Category G 0%
    const exp = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'CH',
    });
    expect(exp.taxRegime).toBe('EXPORT');
    expect(exp.vatCategoryCode).toBe('G');
    expect(exp.vatRatePercent).toBe(0);

    // German § 19 UStG Kleinunternehmer -> Category E 0%
    const exempt = determineEuTaxTreatment({
      sellerCountryCode: 'DE',
      buyerCountryCode: 'DE',
      isSmallBusinessExempt: true,
    });
    expect(exempt.taxRegime).toBe('EXEMPT');
    expect(exempt.vatCategoryCode).toBe('E');
    expect(exempt.vatRatePercent).toBe(0);
  });
});
