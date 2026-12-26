import { describe, expect, it } from 'vitest';
import type { InvoiceDocument } from '../src/types/invoice.js';
import {
  XRECHNUNG_3_0_GUIDELINE_ID,
  ZUGFERD_EN16931_GUIDELINE_ID,
  calculateInvoiceTotals,
  computeLeitwegId,
  computeLineTotalCents,
  generateCiiXml,
  isValidIban,
  isValidLeitwegId,
  mapShopifyOrderToInvoice,
  validateCiiXml,
  validateInvoiceDocument,
} from '../src/einvoice/index.js';
import { createDefaultShopSettings } from '../src/compliance/ledger.js';

function makeBaseInvoice(overrides?: Partial<InvoiceDocument>): InvoiceDocument {
  const shop = createDefaultShopSettings('berlin-shop.myshopify.com');
  const lines = [
    {
      id: '1',
      name: 'Precision CNC Milling Head',
      description: 'Industrial grade 24000 RPM',
      sellerItemId: 'CNC-24K',
      quantity: 2,
      unitCode: 'H87',
      netUnitPrice: 125.5,
      lineTotalCents: computeLineTotalCents({ quantity: 2, netUnitPrice: 125.5 }),
      vatCategoryCode: 'S' as const,
      vatRatePercent: 19,
    },
    {
      id: '2',
      name: 'Technical Reference Manual (DE)',
      sellerItemId: 'BOOK-DE-01',
      quantity: 3,
      unitCode: 'H87',
      netUnitPrice: 19.99,
      lineTotalCents: computeLineTotalCents({ quantity: 3, netUnitPrice: 19.99 }),
      vatCategoryCode: 'S' as const,
      vatRatePercent: 7,
    },
  ];
  const documentCharges = [
    {
      isCharge: true,
      amountCents: 1490,
      reasonCode: 'FC',
      reason: 'DHL Express Shipping',
      vatCategoryCode: 'S' as const,
      vatRatePercent: 19,
    },
  ];
  const documentAllowances = [
    {
      isCharge: false,
      amountCents: 1000,
      reasonCode: '95',
      reason: 'B2B Volume Rebate',
      vatCategoryCode: 'S' as const,
      vatRatePercent: 19,
    },
  ];
  const calc = calculateInvoiceTotals({
    lines,
    documentAllowances,
    documentCharges,
    language: 'de',
  });

  return {
    invoiceNumber: 'RE-2026-000001',
    issueDate: '2026-12-26',
    typeCode: '380',
    currencyCode: 'EUR',
    dueDate: '2027-01-09',
    buyerReference: '04011000-1234512345-06',
    orderReference: '#1042',
    paymentTermsDescription: 'Zahlbar innerhalb von 14 Tagen ohne Abzug.',
    deliveryDate: '2026-12-26',
    seller: shop.seller,
    buyer: {
      buyerId: 'CUST-881',
      name: 'Bundesamt für Digitalisierung Berlin',
      vatId: 'DE298765432',
      address: {
        line1: 'Friedrichstraße 108',
        city: 'Berlin',
        postalCode: '10117',
        countryCode: 'DE',
      },
      electronicAddress: {
        schemeId: 'EM',
        value: 'rechnung@bund-demo.invalid',
      },
    },
    paymentMeans: {
      typeCode: '58',
      information: 'SEPA Credit Transfer',
      paymentReference: 'RE-2026-000001',
      iban: shop.iban,
      accountName: shop.accountName,
      bic: shop.bic,
    },
    lines,
    documentAllowances,
    documentCharges,
    taxBreakdowns: calc.taxBreakdowns,
    totals: calc.totals,
    language: 'de',
    taxRegime: 'DOMESTIC',
    ...overrides,
  };
}

describe('EN 16931 / XRechnung 3.0.2 / ZUGFeRD 2.3 XML Engine & Strict Validator', () => {
  it('validates official KoSIT Leitweg-ID & ISO 13616 IBAN checksums', () => {
    expect(isValidLeitwegId('04011000-1234512345-06')).toBe(true);
    expect(isValidLeitwegId('04011000-1234512345-07')).toBe(false);
    const computed = computeLeitwegId('991', '12345ABC');
    expect(isValidLeitwegId(computed)).toBe(true);

    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('FR7630006000011234567890189')).toBe(true);
    expect(isValidIban('DE89370400440532013001')).toBe(false);
  });

  it('generates valid XRechnung 3.0.2 XML with mixed 19% + 7% VAT, allowances, charges, and exact XSD ordering', () => {
    const doc = makeBaseInvoice();
    const domResult = validateInvoiceDocument(doc, 'XRECHNUNG_3_0');
    expect(domResult.valid).toBe(true);
    expect(domResult.errors).toEqual([]);
    expect(domResult.checkedRulesCount).toBeGreaterThan(25);

    const xml = generateCiiXml(doc, 'XRECHNUNG_3_0');
    expect(xml).toContain(XRECHNUNG_3_0_GUIDELINE_ID);
    expect(xml).toContain('<ram:BuyerReference>04011000-1234512345-06</ram:BuyerReference>');
    expect(xml).toContain('<ram:IBANID>DE89370400440532013000</ram:IBANID>');
    expect(xml).toContain('<ram:BICID>COBADEFFXXX</ram:BICID>');

    // Verify exact CII D16B XSD order
    const idxLine = xml.indexOf('<ram:IncludedSupplyChainTradeLineItem>');
    const idxAgreement = xml.indexOf('<ram:ApplicableHeaderTradeAgreement>');
    const idxDelivery = xml.indexOf('<ram:ApplicableHeaderTradeDelivery>');
    const idxSettlement = xml.indexOf('<ram:ApplicableHeaderTradeSettlement>');
    expect(idxLine).toBeGreaterThan(0);
    expect(idxLine).toBeLessThan(idxAgreement);
    expect(idxAgreement).toBeLessThan(idxDelivery);
    expect(idxDelivery).toBeLessThan(idxSettlement);

    // Independent XML parser & exact cent reconciliation check
    const xmlResult = validateCiiXml(xml);
    expect(xmlResult.valid).toBe(true);
    expect(xmlResult.profile).toBe('XRECHNUNG_3_0');

    // Exact cent check:
    // Line 1: 2 * 125.50 = 251.00 (19%)
    // Line 2: 3 * 19.99  =  59.97 (7%)
    // LineTotal = 310.97, Allowance = 10.00 (19%), Charge = 14.90 (19%)
    // TaxBasis = 315.87 (19% basis = 255.90 -> VAT 48.62; 7% basis = 59.97 -> VAT 4.20)
    // TotalTax = 52.82, GrandTotal = 368.69
    expect(doc.totals.lineTotalCents).toBe(31097);
    expect(doc.totals.taxBasisTotalCents).toBe(31587);
    expect(doc.totals.taxTotalCents).toBe(5282);
    expect(doc.totals.grandTotalCents).toBe(36869);
  });

  it('generates valid ZUGFeRD 2.3 / Factur-X EN 16931 XML for EU Reverse Charge (AE) and Intra-Community (K)', () => {
    const aeLine = {
      id: '1',
      name: 'B2B Cloud Analytics Enterprise License',
      quantity: 1,
      unitCode: 'C62',
      netUnitPrice: 1200,
      lineTotalCents: 120000,
      vatCategoryCode: 'AE' as const,
      vatRatePercent: 0,
    };
    const aeCalc = calculateInvoiceTotals({ lines: [aeLine], language: 'fr' });
    const aeDoc = makeBaseInvoice({
      buyerReference: 'FR-PO-9910',
      buyer: {
        name: 'Atelier Lumière SAS',
        vatId: 'FR40303265045',
        address: {
          line1: '18 Rue de Rivoli',
          city: 'Paris',
          postalCode: '75004',
          countryCode: 'FR',
        },
        electronicAddress: { schemeId: 'EM', value: 'compta@lumiere.fr' },
      },
      lines: [aeLine],
      documentAllowances: [],
      documentCharges: [],
      taxBreakdowns: aeCalc.taxBreakdowns,
      totals: aeCalc.totals,
      language: 'fr',
      taxRegime: 'REVERSE_CHARGE',
    });

    const facturxXml = generateCiiXml(aeDoc, 'ZUGFERD_2_3_EN16931');
    expect(facturxXml).toContain(ZUGFERD_EN16931_GUIDELINE_ID);
    expect(facturxXml).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
    expect(facturxXml).toContain('<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>');
    expect(validateCiiXml(facturxXml).valid).toBe(true);

    // Intra-Community Supply (K)
    const kLine = { ...aeLine, vatCategoryCode: 'K' as const };
    const kCalc = calculateInvoiceTotals({ lines: [kLine], language: 'de' });
    const kDoc = makeBaseInvoice({
      buyer: aeDoc.buyer,
      lines: [kLine],
      documentAllowances: [],
      documentCharges: [],
      taxBreakdowns: kCalc.taxBreakdowns,
      totals: kCalc.totals,
      taxRegime: 'INTRA_COMMUNITY',
    });
    const kXml = generateCiiXml(kDoc, 'XRECHNUNG_3_0');
    expect(kXml).toContain('<ram:CategoryCode>K</ram:CategoryCode>');
    expect(kXml).toContain('<ram:ExemptionReasonCode>VATEX-EU-IC</ram:ExemptionReasonCode>');
    expect(validateCiiXml(kXml).valid).toBe(true);
  });

  it('generates valid EN 16931 Credit Note (TypeCode 381) referencing original invoice BT-25/BT-26', () => {
    const doc = makeBaseInvoice({
      invoiceNumber: 'GS-2026-000001',
      typeCode: '381',
      precedingInvoices: [{ invoiceNumber: 'RE-2026-000001', issueDate: '2026-12-26' }],
    });
    const xml = generateCiiXml(doc, 'XRECHNUNG_3_0');
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(xml).toContain('<ram:IssuerAssignedID>RE-2026-000001</ram:IssuerAssignedID>');
    expect(validateInvoiceDocument(doc, 'XRECHNUNG_3_0').valid).toBe(true);
    expect(validateCiiXml(xml).valid).toBe(true);
  });

  it('strictly rejects 1-cent arithmetic tampering, missing buyer VAT on AE, bad Leitweg-ID, and bad IBAN', () => {
    // 1. 1-cent GrandTotal mismatch
    const tamperedTotals = makeBaseInvoice();
    tamperedTotals.totals = {
      ...tamperedTotals.totals,
      grandTotalCents: tamperedTotals.totals.grandTotalCents + 1,
    };
    const res1 = validateInvoiceDocument(tamperedTotals, 'XRECHNUNG_3_0');
    expect(res1.valid).toBe(false);
    expect(res1.errors.some((e) => e.code === 'BR-CO-15')).toBe(true);

    // 2. Raw XML 1-cent tampering detected by independent validateCiiXml
    const goodXml = generateCiiXml(makeBaseInvoice(), 'XRECHNUNG_3_0');
    const tamperedXml = goodXml.replace(
      '<ram:GrandTotalAmount>368.69</ram:GrandTotalAmount>',
      '<ram:GrandTotalAmount>368.70</ram:GrandTotalAmount>',
    );
    const resXml = validateCiiXml(tamperedXml);
    expect(resXml.valid).toBe(false);
    expect(resXml.errors.some((e) => e.code === 'BR-CO-15')).toBe(true);

    // 3. Invalid Leitweg-ID check digit
    const badLeitweg = makeBaseInvoice({ buyerReference: '04011000-1234512345-99' });
    const resLw = validateInvoiceDocument(badLeitweg, 'XRECHNUNG_3_0');
    expect(resLw.valid).toBe(false);
    expect(resLw.errors.some((e) => e.code === 'BR-DE-15-LEITWEG')).toBe(true);

    // 4. Reverse Charge (AE) without buyer VAT ID
    const aeLine = {
      id: '1',
      name: 'Consulting',
      quantity: 1,
      unitCode: 'HUR',
      netUnitPrice: 100,
      lineTotalCents: 10000,
      vatCategoryCode: 'AE' as const,
      vatRatePercent: 0,
    };
    const aeCalc = calculateInvoiceTotals({ lines: [aeLine] });
    const noBuyerVat = makeBaseInvoice({
      buyer: {
        name: 'No VAT Corp',
        address: { line1: 'Rue 1', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
        electronicAddress: { schemeId: 'EM', value: 'a@b.fr' },
      },
      lines: [aeLine],
      documentAllowances: [],
      documentCharges: [],
      taxBreakdowns: aeCalc.taxBreakdowns,
      totals: aeCalc.totals,
    });
    const resAe = validateInvoiceDocument(noBuyerVat, 'XRECHNUNG_3_0');
    expect(resAe.valid).toBe(false);
    expect(resAe.errors.some((e) => e.code === 'BR-AE-02')).toBe(true);

    // 5. Invalid IBAN
    const badIban = makeBaseInvoice();
    badIban.paymentMeans = { ...badIban.paymentMeans, iban: 'DE00370400440532013000' };
    const resIban = validateInvoiceDocument(badIban, 'XRECHNUNG_3_0');
    expect(resIban.valid).toBe(false);
    expect(resIban.errors.some((e) => e.code === 'BR-DE-19')).toBe(true);
  });

  it('reconciles complex Shopify EU tax-inclusive order (19% + 7% + line discounts + shipping) to exact cent EN 16931 validity', () => {
    const shop = createDefaultShopSettings('berlin-taxincl.myshopify.com');
    const doc = mapShopifyOrderToInvoice({
      shop,
      invoiceNumber: 'RE-2026-000099',
      order: {
        id: 440199,
        name: '#DE-4401',
        created_at: '2026-12-26T12:00:00Z',
        financial_status: 'paid',
        currency: 'EUR',
        taxes_included: true,
        total_discounts: '10.00',
        total_price: '74.77',
        email: 'einkauf@firma.de',
        billing_address: {
          company: 'Rheinland Handel GmbH',
          address1: 'Hohe Str. 52',
          city: 'Köln',
          zip: '50667',
          country_code: 'DE',
        },
        line_items: [
          {
            id: 1,
            title: 'LED Worklight 19%',
            sku: 'LED-19',
            quantity: 3,
            price: '19.99',
            discount_allocations: [{ amount: '5.00' }],
            tax_lines: [{ title: 'MwSt', price: '8.77', rate: 0.19 }],
          },
          {
            id: 2,
            title: 'Fachbuch Steuerrecht 7%',
            sku: 'BOOK-7',
            quantity: 2,
            price: '9.95',
            tax_lines: [{ title: 'MwSt', price: '1.30', rate: 0.07 }],
          },
        ],
        shipping_lines: [
          {
            title: 'DHL Paket',
            price: '4.90',
            tax_lines: [{ title: 'MwSt', price: '0.78', rate: 0.19 }],
          },
        ],
      },
    });

    expect(doc.taxBreakdowns).toHaveLength(2);
    expect(doc.documentAllowances).toHaveLength(1); // residual €5.00 order discount!
    expect(doc.documentCharges).toHaveLength(1); // shipping
    expect(doc.totals.duePayableCents).toBe(0); // paid online via Shopify

    const domCheck = validateInvoiceDocument(doc, 'XRECHNUNG_3_0');
    expect(domCheck.valid).toBe(true);
    const xXml = generateCiiXml(doc, 'XRECHNUNG_3_0');
    expect(validateCiiXml(xXml).valid).toBe(true);
    const fXml = generateCiiXml(doc, 'ZUGFERD_2_3_EN16931');
    expect(validateCiiXml(fXml).valid).toBe(true);
  });
});
