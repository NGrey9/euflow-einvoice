import { describe, expect, it } from 'vitest';
import type { InvoiceDocument, InvoiceLanguage } from '../src/types/invoice.js';
import {
  calculateInvoiceTotals,
  computeLineTotalCents,
  extractFacturXXml,
  generatePdfA3Hybrid,
  validateCiiXml,
} from '../src/einvoice/index.js';
import { createDefaultShopSettings } from '../src/compliance/ledger.js';

function createSampleHybridDoc(language: InvoiceLanguage, typeCode: '380' | '381' = '380'): InvoiceDocument {
  const shop = createDefaultShopSettings('hybrid-test.myshopify.com');
  const lines = [
    {
      id: '1',
      name: 'Wärmepumpen-Steuerung Pro (Übersicht & Prüfung)',
      description: 'Édition européenne conforme EN 16931',
      sellerItemId: 'WP-PRO-99',
      quantity: 2,
      unitCode: 'H87',
      netUnitPrice: 349.95,
      lineTotalCents: computeLineTotalCents({ quantity: 2, netUnitPrice: 349.95 }),
      vatCategoryCode: 'S' as const,
      vatRatePercent: 19,
    },
  ];
  const calc = calculateInvoiceTotals({ lines, language });
  return {
    invoiceNumber: typeCode === '381' ? 'GS-2026-000001' : 'RE-2026-000042',
    issueDate: '2026-12-26',
    typeCode,
    currencyCode: 'EUR',
    dueDate: '2027-01-09',
    buyerReference: '04011000-1234512345-06',
    orderReference: '#2042',
    paymentTermsDescription: 'Zahlbar innerhalb von 14 Tagen.',
    deliveryDate: '2026-12-26',
    precedingInvoices:
      typeCode === '381'
        ? [{ invoiceNumber: 'RE-2026-000042', issueDate: '2026-12-26' }]
        : undefined,
    seller: shop.seller,
    buyer: {
      name: 'Société Énergie Müller GmbH',
      vatId: 'DE299887766',
      address: {
        line1: 'Königsallee 60F',
        city: 'Düsseldorf',
        postalCode: '40212',
        countryCode: 'DE',
      },
      electronicAddress: { schemeId: 'EM', value: 'ap@energie-mueller.de' },
    },
    paymentMeans: {
      typeCode: '58',
      information: 'SEPA Credit Transfer',
      paymentReference: 'RE-2026-000042',
      iban: shop.iban,
      accountName: shop.accountName,
      bic: shop.bic,
    },
    lines,
    taxBreakdowns: calc.taxBreakdowns,
    totals: calc.totals,
    language,
    taxRegime: 'DOMESTIC',
    gobdHash: 'a3b9c8d7e6f50123456789abcdef0123456789abcdef0123456789abcdef0123',
  };
}

describe('PDF/A-3B Hybrid ZUGFeRD 2.3 / Factur-X Generator & Byte-for-Byte Extractor', () => {
  it.each<InvoiceLanguage>(['de', 'fr', 'en'])(
    'generates PDF/A-3B in language "%s" with AFRelationship /Alternative, XMP pdfaid=3B, and byte-for-byte factur-x.xml round-trip',
    async (lang) => {
      const doc = createSampleHybridDoc(lang);
      const generated = await generatePdfA3Hybrid(doc, { language: lang });

      // Valid PDF binary header
      expect(Buffer.from(generated.pdfBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
      expect(generated.pdfBytes.length).toBeGreaterThan(2000);

      // Independent extraction back from generated PDF bytes
      const extracted = await extractFacturXXml(generated.pdfBytes);
      expect(extracted.filename).toBe('factur-x.xml');
      expect(extracted.afRelationship).toBe('Alternative');
      expect(extracted.hasPdfA3Id).toBe(true);
      expect(extracted.hasFacturXSchema).toBe(true);
      expect(extracted.hasOutputIntent).toBe(true);

      // Exact byte-for-byte identity check
      expect(
        Buffer.compare(
          Buffer.from(extracted.xmlBytes),
          Buffer.from(generated.embeddedXmlBytes),
        ),
      ).toBe(0);
      expect(extracted.xmlString).toBe(generated.embeddedXml);

      // Extracted XML passes independent EN 16931 validator
      const xmlValidation = validateCiiXml(extracted.xmlString);
      expect(xmlValidation.valid).toBe(true);
      expect(xmlValidation.profile).toBe('ZUGFERD_2_3_EN16931');
    },
  );

  it('embeds Credit Note (TypeCode 381) XML cleanly in PDF/A-3B with byte-for-byte fidelity', async () => {
    const cnDoc = createSampleHybridDoc('de', '381');
    const generated = await generatePdfA3Hybrid(cnDoc);
    const extracted = await extractFacturXXml(generated.pdfBytes);

    expect(
      Buffer.compare(
        Buffer.from(extracted.xmlBytes),
        Buffer.from(generated.embeddedXmlBytes),
      ),
    ).toBe(0);
    expect(extracted.xmlString).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(extracted.xmlString).toContain('<ram:IssuerAssignedID>RE-2026-000042</ram:IssuerAssignedID>');
    expect(validateCiiXml(extracted.xmlString).valid).toBe(true);
  });
});
