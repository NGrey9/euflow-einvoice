import { describe, expect, it } from 'vitest';
import type { InvoiceDocument } from '../src/types/invoice.js';
import { generateDatevExtfCsv, resolveDatevAccount } from '../src/compliance/datev.js';
import { createDefaultShopSettings } from '../src/compliance/ledger.js';
import { calculateInvoiceTotals, computeLineTotalCents } from '../src/einvoice/money.js';

function makeDoc(params: {
  invoiceNumber: string;
  typeCode: '380' | '381';
  vatCategory: 'S' | 'AE' | 'K' | 'G' | 'E';
  vatRate: number;
  netEur: number;
  buyerCountry: string;
  buyerVatId?: string;
}): InvoiceDocument {
  const shop = createDefaultShopSettings('datev-test.myshopify.com');
  const lines = [
    {
      id: '1',
      name: 'Product Line',
      quantity: 1,
      unitCode: 'H87',
      netUnitPrice: params.netEur,
      lineTotalCents: computeLineTotalCents({ quantity: 1, netUnitPrice: params.netEur }),
      vatCategoryCode: params.vatCategory,
      vatRatePercent: params.vatRate,
    },
  ];
  const calc = calculateInvoiceTotals({ lines, language: 'de' });
  return {
    invoiceNumber: params.invoiceNumber,
    issueDate: '2026-12-26',
    typeCode: params.typeCode,
    currencyCode: 'EUR',
    buyerReference: 'REF-1',
    orderReference: '#1001',
    deliveryDate: '2026-12-26',
    seller: shop.seller,
    buyer: {
      name: 'Kunde GmbH',
      vatId: params.buyerVatId,
      address: {
        line1: 'Str. 1',
        city: 'Berlin',
        postalCode: '10115',
        countryCode: params.buyerCountry,
      },
      electronicAddress: { schemeId: 'EM', value: 'ap@kunde.eu' },
    },
    paymentMeans: {
      typeCode: '58',
      iban: shop.iban,
      bic: shop.bic,
    },
    lines,
    taxBreakdowns: calc.taxBreakdowns,
    totals: calc.totals,
    language: 'de',
    taxRegime:
      params.vatCategory === 'AE'
        ? 'REVERSE_CHARGE'
        : params.vatCategory === 'K'
          ? 'INTRA_COMMUNITY'
          : 'DOMESTIC',
  };
}

describe('German DATEV EXTF CSV Exporter (SKR03 & SKR04 + BU-Schlüssel)', () => {
  it('maps SKR03 and SKR04 accounts and BU-Schlüssel accurately across VAT categories', () => {
    expect(resolveDatevAccount('SKR03', 'S', 19)).toMatchObject({
      revenueAccount: '8400',
      buSchluessel: '3',
    });
    expect(resolveDatevAccount('SKR03', 'S', 7)).toMatchObject({
      revenueAccount: '8300',
      buSchluessel: '2',
    });
    expect(resolveDatevAccount('SKR03', 'AE', 0)).toMatchObject({
      revenueAccount: '8336',
      buSchluessel: '94',
    });
    expect(resolveDatevAccount('SKR03', 'K', 0)).toMatchObject({
      revenueAccount: '8125',
      buSchluessel: '41',
    });

    expect(resolveDatevAccount('SKR04', 'S', 19)).toMatchObject({
      revenueAccount: '4400',
      buSchluessel: '3',
    });
    expect(resolveDatevAccount('SKR04', 'S', 7)).toMatchObject({
      revenueAccount: '4300',
      buSchluessel: '2',
    });
    expect(resolveDatevAccount('SKR04', 'AE', 0)).toMatchObject({
      revenueAccount: '4336',
      buSchluessel: '94',
    });
    expect(resolveDatevAccount('SKR04', 'K', 0)).toMatchObject({
      revenueAccount: '4125',
      buSchluessel: '41',
    });
  });

  it('produces valid DATEV EXTF v700 Buchungsstapel CSV with German comma decimals, Soll/Haben Credit Notes, and EU VAT ID', () => {
    const docs: InvoiceDocument[] = [
      makeDoc({
        invoiceNumber: 'RE-2026-000001',
        typeCode: '380',
        vatCategory: 'S',
        vatRate: 19,
        netEur: 100, // gross 119,00
        buyerCountry: 'DE',
      }),
      makeDoc({
        invoiceNumber: 'RE-2026-000002',
        typeCode: '380',
        vatCategory: 'AE',
        vatRate: 0,
        netEur: 500, // gross 500,00 Reverse Charge
        buyerCountry: 'FR',
        buyerVatId: 'FR40303265045',
      }),
      makeDoc({
        invoiceNumber: 'GS-2026-000001',
        typeCode: '381',
        vatCategory: 'S',
        vatRate: 19,
        netEur: 50, // credit note gross 59,50 -> "H"
        buyerCountry: 'DE',
      }),
    ];

    const res = generateDatevExtfCsv(docs, {
      chartOfAccounts: 'SKR03',
      consultantNumber: 123456,
      clientNumber: 10001,
      fiscalYearStart: '20260101',
      dateFrom: '20261201',
      dateTo: '20261231',
    });

    expect(res.bookingRowCount).toBe(3);
    // 119.00 + 500.00 - 59.50 = 559.50 EUR = 55950 cents
    expect(res.totalGrossCents).toBe(55950);
    expect(res.csv.includes('\r\n')).toBe(true);

    const lines = res.csv.trim().split('\r\n');
    expect(lines).toHaveLength(5); // Header + Column Names + 3 bookings

    // Row 1: EXTF metadata header
    expect(lines[0]!.startsWith('"EXTF";700;21;"Buchungsstapel";12;')).toBe(true);
    expect(lines[0]).toContain(';123456;10001;20260101;4;20261201;20261231;');
    expect(lines[0]).toContain(';"03";');

    // Row 2: Official DATEV column names
    expect(lines[1]).toContain('Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz');
    expect(lines[1]).toContain('BU-Schlüssel;Belegdatum;Belegfeld 1');

    // Row 3: 19% Domestic Invoice -> Soll ("S"), 119,00, Konto 10000, Gegenkonto 8400, BU 3, Belegdatum 2612
    const row1Cols = lines[2]!.split(';');
    expect(row1Cols[0]).toBe('119,00');
    expect(row1Cols[1]).toBe('"S"');
    expect(row1Cols[6]).toBe('10000');
    expect(row1Cols[7]).toBe('8400');
    expect(row1Cols[8]).toBe('3');
    expect(row1Cols[9]).toBe('2612');
    expect(row1Cols[10]).toBe('"RE-2026-000001"');

    // Row 4: EU Reverse Charge -> 500,00, Gegenkonto 8336, BU 94, EU-Land u. UStID = "FR40303265045"
    const row2Cols = lines[3]!.split(';');
    expect(row2Cols[0]).toBe('500,00');
    expect(row2Cols[7]).toBe('8336');
    expect(row2Cols[8]).toBe('94');
    expect(row2Cols[39]).toBe('"FR40303265045"');

    // Row 5: Credit Note 381 -> Haben ("H"), 59,50
    const row3Cols = lines[4]!.split(';');
    expect(row3Cols[0]).toBe('59,50');
    expect(row3Cols[1]).toBe('"H"');
    expect(row3Cols[10]).toBe('"GS-2026-000001"');
  });
});
