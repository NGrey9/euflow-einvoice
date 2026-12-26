import type {
  ChartOfAccounts,
  InvoiceDocument,
  VatCategoryCode,
} from '../types/invoice.js';
import { centsToGermanDecimal } from '../einvoice/money.js';

/**
 * German DATEV EXTF (Buchungsstapel Format Version 700, Category 21) CSV Exporter
 * Compatible with DATEV Unternehmen Online / DATEV Kanzlei-Rechnungswesen for German Steuerberater.
 */

export interface DatevExportOptions {
  chartOfAccounts: ChartOfAccounts;
  consultantNumber: number; // Beraternummer (1001..9999999)
  clientNumber: number; // Mandantennummer (1..99999)
  fiscalYearStart: string; // YYYYMMDD e.g. 20260101
  dateFrom: string; // YYYYMMDD
  dateTo: string; // YYYYMMDD
  batchLabel?: string;
  currency?: string;
  debtorAccount?: string; // Default Debitor Sammelkonto 10000
}

export interface DatevAccountMapping {
  revenueAccount: string; // Gegenkonto (Erlöskonto)
  buSchluessel: string; // DATEV BU-Schlüssel
  description: string;
}

/**
 * Official German SKR03 & SKR04 Revenue Account + DATEV BU-Schlüssel mapping.
 *
 * BU-Schlüssel Reference (DATEV):
 * - "3"  : Umsatzsteuer 19% (Standard rate DE)
 * - "2"  : Umsatzsteuer 7%  (Reduced rate DE)
 * - "41" : Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1b UStG / EN 16931 Category K)
 * - "94" : Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG Reverse Charge / Category AE)
 * - "40" : Steuerfreie Umsätze / Ausfuhrlieferung (§ 4 Nr. 1a / § 19 UStG / Category G / E)
 * - ""   : No BU override
 */
export function resolveDatevAccount(
  chart: ChartOfAccounts,
  category: VatCategoryCode,
  ratePercent: number,
): DatevAccountMapping {
  if (chart === 'SKR04') {
    if (category === 'S') {
      if (Math.abs(ratePercent - 19) < 0.01) {
        return { revenueAccount: '4400', buSchluessel: '3', description: 'Erlöse 19% USt' };
      }
      if (Math.abs(ratePercent - 7) < 0.01) {
        return { revenueAccount: '4300', buSchluessel: '2', description: 'Erlöse 7% USt' };
      }
      return { revenueAccount: '4320', buSchluessel: '3', description: `Erlöse ${ratePercent}% USt` };
    }
    if (category === 'K') {
      return {
        revenueAccount: '4125',
        buSchluessel: '41',
        description: 'Steuerfreie igL § 4 Nr. 1b UStG',
      };
    }
    if (category === 'AE') {
      return {
        revenueAccount: '4336',
        buSchluessel: '94',
        description: 'Reverse Charge EU § 13b UStG',
      };
    }
    if (category === 'G') {
      return {
        revenueAccount: '4120',
        buSchluessel: '40',
        description: 'Steuerfreie Ausfuhrlieferung',
      };
    }
    return {
      revenueAccount: '4100',
      buSchluessel: '40',
      description: 'Steuerfreie Umsätze',
    };
  }

  // Default: SKR03
  if (category === 'S') {
    if (Math.abs(ratePercent - 19) < 0.01) {
      return { revenueAccount: '8400', buSchluessel: '3', description: 'Erlöse 19% USt' };
    }
    if (Math.abs(ratePercent - 7) < 0.01) {
      return { revenueAccount: '8300', buSchluessel: '2', description: 'Erlöse 7% USt' };
    }
    return { revenueAccount: '8320', buSchluessel: '3', description: `Erlöse ${ratePercent}% USt` };
  }
  if (category === 'K') {
    return {
      revenueAccount: '8125',
      buSchluessel: '41',
      description: 'Steuerfreie igL § 4 Nr. 1b UStG',
    };
  }
  if (category === 'AE') {
    return {
      revenueAccount: '8336',
      buSchluessel: '94',
      description: 'Reverse Charge EU § 13b UStG',
    };
  }
  if (category === 'G') {
    return {
      revenueAccount: '8120',
      buSchluessel: '40',
      description: 'Steuerfreie Ausfuhrlieferung',
    };
  }
  return {
    revenueAccount: '8100',
    buSchluessel: '40',
    description: 'Steuerfreie Umsätze',
  };
}

function csvQuote(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  return `"${clean.replace(/"/g, '""')}"`;
}

function formatDatevTimestamp(date: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}` +
    `${pad(date.getUTCMilliseconds(), 3)}`
  );
}

/**
 * Convert YYYY-MM-DD to DATEV Belegdatum DDMM (4 digits).
 */
function toDatevBelegdatum(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return '0101';
  return `${match[3]}${match[2]}`;
}

/**
 * DATEV EXTF Standard Column Headers (Buchungsstapel v700 — core columns 1..42 including EU-Land u. UStID & EU-Steuersatz)
 */
const DATEV_COLUMN_HEADERS = [
  'Umsatz (ohne Soll/Haben-Kz)',
  'Soll/Haben-Kennzeichen',
  'WKZ Umsatz',
  'Kurs',
  'Basis-Umsatz',
  'WKZ Basis-Umsatz',
  'Konto',
  'Gegenkonto (ohne BU-Schlüssel)',
  'BU-Schlüssel',
  'Belegdatum',
  'Belegfeld 1',
  'Belegfeld 2',
  'Skonto',
  'Buchungstext',
  'Postensperre',
  'Diverse Adressnummer',
  'Geschäftspartnerbank',
  'Sachverhalt',
  'Zinssperre',
  'Beleglink',
  'Beleginfo - Art 1',
  'Beleginfo - Inhalt 1',
  'Beleginfo - Art 2',
  'Beleginfo - Inhalt 2',
  'Beleginfo - Art 3',
  'Beleginfo - Inhalt 3',
  'Beleginfo - Art 4',
  'Beleginfo - Inhalt 4',
  'Beleginfo - Art 5',
  'Beleginfo - Inhalt 5',
  'Beleginfo - Art 6',
  'Beleginfo - Inhalt 6',
  'Beleginfo - Art 7',
  'Beleginfo - Inhalt 7',
  'Beleginfo - Art 8',
  'Beleginfo - Inhalt 8',
  'KOST1 - Kostenstelle',
  'KOST2 - Kostenstelle',
  'Kost-Menge',
  'EU-Land u. UStID',
  'EU-Steuersatz',
];

export interface DatevExportResult {
  csv: string;
  filename: string;
  bookingRowCount: number;
  totalGrossCents: number;
}

/**
 * Generates a DATEV EXTF Buchungsstapel CSV file ready for import by a German Steuerberater.
 * Emits one booking line per VAT breakdown bucket per finalized invoice / credit note.
 */
export function generateDatevExtfCsv(
  invoices: InvoiceDocument[],
  options: DatevExportOptions,
): DatevExportResult {
  const created = formatDatevTimestamp(new Date());
  const skrCode = options.chartOfAccounts === 'SKR04' ? '04' : '03';
  const currency = (options.currency ?? 'EUR').toUpperCase();
  const batchLabel = options.batchLabel ?? `EUFlow ${options.chartOfAccounts} Export`;
  const debtorAccount = options.debtorAccount ?? '10000';

  // Row 1: Official DATEV EXTF Header (Version 700, Format Category 21 = Buchungsstapel, Format Version 12)
  const headerFields = [
    csvQuote('EXTF'),
    '700',
    '21',
    csvQuote('Buchungsstapel'),
    '12',
    created,
    '',
    csvQuote('RE'),
    csvQuote('EUFlow'),
    csvQuote(''),
    String(options.consultantNumber),
    String(options.clientNumber),
    options.fiscalYearStart,
    '4', // Sachkontenlänge
    options.dateFrom,
    options.dateTo,
    csvQuote(batchLabel.slice(0, 30)),
    csvQuote('EF'),
    '1', // Buchungstyp 1 = Finanzbuchführung
    '0', // Rechnungslegungszweck
    '0', // Festschreibung (0 = offen für Steuerberater-Prüfung)
    csvQuote(currency),
    '',
    '',
    '',
    csvQuote(''),
    '',
    '',
    csvQuote(skrCode),
    '',
    '',
  ];

  const rows: string[] = [
    headerFields.join(';'),
    DATEV_COLUMN_HEADERS.join(';'),
  ];

  let bookingRowCount = 0;
  let totalGrossCents = 0;

  for (const inv of invoices) {
    // Invoice (380) = "S" (Soll / Receivable debit), Credit Note (381) = "H" (Haben / Credit reversal)
    const sollHaben = inv.typeCode === '381' ? 'H' : 'S';
    const belegdatum = toDatevBelegdatum(inv.issueDate);
    const belegfeld1 = inv.invoiceNumber.slice(0, 36);
    const belegfeld2 = (inv.orderReference ?? '').slice(0, 12);

    for (const tb of inv.taxBreakdowns) {
      const grossBucketCents = Math.abs(tb.basisCents + tb.taxCents);
      if (grossBucketCents === 0) continue;

      const mapping = resolveDatevAccount(
        options.chartOfAccounts,
        tb.categoryCode,
        tb.ratePercent,
      );

      const bookingText = `${inv.typeCode === '381' ? 'GS' : 'RE'} ${inv.buyer.name} (${mapping.description})`.slice(
        0,
        60,
      );

      const euVatIdField =
        (tb.categoryCode === 'AE' || tb.categoryCode === 'K') && inv.buyer.vatId
          ? csvQuote(inv.buyer.vatId.toUpperCase())
          : '';
      const euTaxRateField =
        tb.categoryCode === 'AE' || tb.categoryCode === 'K' ? '0,00' : '';

      const cols = new Array<string>(DATEV_COLUMN_HEADERS.length).fill('');
      cols[0] = centsToGermanDecimal(grossBucketCents); // Umsatz (ohne Soll/Haben-Kz)
      cols[1] = csvQuote(sollHaben); // Soll/Haben-Kennzeichen
      cols[2] = csvQuote(inv.currencyCode.toUpperCase()); // WKZ Umsatz
      cols[6] = debtorAccount; // Konto (Debitor)
      cols[7] = mapping.revenueAccount; // Gegenkonto (Erlöskonto SKR03/SKR04)
      cols[8] = mapping.buSchluessel; // BU-Schlüssel
      cols[9] = belegdatum; // Belegdatum DDMM
      cols[10] = csvQuote(belegfeld1); // Belegfeld 1
      cols[11] = belegfeld2 ? csvQuote(belegfeld2) : ''; // Belegfeld 2
      cols[13] = csvQuote(bookingText); // Buchungstext
      cols[39] = euVatIdField; // EU-Land u. UStID
      cols[40] = euTaxRateField; // EU-Steuersatz

      rows.push(cols.join(';'));
      bookingRowCount += 1;
      totalGrossCents += inv.typeCode === '381' ? -grossBucketCents : grossBucketCents;
    }
  }

  return {
    csv: rows.join('\r\n') + '\r\n',
    filename: `EXTF_EUFlow_${options.chartOfAccounts}_${options.dateFrom}_${options.dateTo}.csv`,
    bookingRowCount,
    totalGrossCents,
  };
}
