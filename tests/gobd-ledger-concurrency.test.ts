import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { InvoiceDocument } from '../src/types/invoice.js';
import {
  GoBDLedger,
  createDefaultShopSettings,
} from '../src/compliance/ledger.js';
import { calculateInvoiceTotals, computeLineTotalCents } from '../src/einvoice/money.js';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'euflow-gobd-'));
  tempDirs.push(dir);
  return path.join(dir, 'ledger.sqlite');
}

function buildValidDoc(
  shopDomain: string,
  allocatedNumber: string,
  amountEur: number,
): InvoiceDocument {
  const shop = createDefaultShopSettings(shopDomain);
  const lines = [
    {
      id: '1',
      name: 'Enterprise Software Subscription',
      quantity: 1,
      unitCode: 'C62',
      netUnitPrice: amountEur,
      lineTotalCents: computeLineTotalCents({ quantity: 1, netUnitPrice: amountEur }),
      vatCategoryCode: 'S' as const,
      vatRatePercent: 19,
    },
  ];
  const calc = calculateInvoiceTotals({ lines, language: 'de' });
  return {
    invoiceNumber: allocatedNumber,
    issueDate: '2026-12-26',
    typeCode: '380',
    currencyCode: 'EUR',
    dueDate: '2027-01-09',
    buyerReference: `REF-${allocatedNumber}`,
    deliveryDate: '2026-12-26',
    seller: shop.seller,
    buyer: {
      name: 'Musterkunde GmbH',
      vatId: 'DE298765432',
      address: {
        line1: 'Alexanderplatz 1',
        city: 'Berlin',
        postalCode: '10178',
        countryCode: 'DE',
      },
      electronicAddress: { schemeId: 'EM', value: 'ap@musterkunde.de' },
    },
    paymentMeans: {
      typeCode: '58',
      paymentReference: allocatedNumber,
      iban: shop.iban,
      bic: shop.bic,
      accountName: shop.accountName,
    },
    lines,
    taxBreakdowns: calc.taxBreakdowns,
    totals: calc.totals,
    language: 'de',
    taxRegime: 'DOMESTIC',
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore Windows transient lock cleanup
    }
  }
});

describe('GoBD Immutable Gapless Sequential Numbering (SQLite WAL)', () => {
  it('issues 50 concurrent invoices across simultaneous WAL connections with 0 gaps and 0 duplicates', async () => {
    const dbPath = createTempDbPath();
    const shopDomain = 'concurrency-shop.myshopify.com';
    const primaryLedger = new GoBDLedger(dbPath);
    primaryLedger.ensureShop(shopDomain);

    // Open 5 separate SQLite WAL connections simulating parallel worker instances
    const pool = [primaryLedger];
    for (let i = 0; i < 4; i++) {
      pool.push(new GoBDLedger(dbPath));
    }

    try {
      const results = await Promise.all(
        Array.from({ length: 50 }, (_, idx) =>
          Promise.resolve().then(() => {
            const conn = pool[idx % pool.length]!;
            return conn.issueDocumentAtomic({
              shopDomain,
              docType: 'INVOICE',
              shopifyOrderId: `order-concurrent-${idx + 1}`,
              shopifyOrderName: `#${2000 + idx}`,
              buildDocument: (num) => buildValidDoc(shopDomain, num, 100 + idx),
            });
          }),
        ),
      );

      expect(results).toHaveLength(50);
      expect(results.every((r) => r.created)).toBe(true);

      const seqs = results.map((r) => r.record.seqNumber).sort((a, b) => a - b);
      const numbers = new Set(results.map((r) => r.record.invoiceNumber));
      expect(numbers.size).toBe(50);
      expect(seqs).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));

      // Verify full GoBD SHA-256 hash chain and zero gaps
      const audit = primaryLedger.verifyAuditChain(shopDomain);
      expect(audit.valid).toBe(true);
      expect(audit.totalRecords).toBe(50);
      expect(audit.invoiceCount).toBe(50);
      expect(audit.sequenceGaps).toEqual([]);
      expect(audit.hashMismatches).toEqual([]);
    } finally {
      for (const conn of pool) {
        conn.close();
      }
    }
  });

  it('rolls back failed EN 16931 validation with 0 sequence gaps and never counts cancelled/draft orders toward quota', () => {
    const dbPath = createTempDbPath();
    const shopDomain = 'rollback-shop.myshopify.com';
    const ledger = new GoBDLedger(dbPath);

    try {
      ledger.ensureShop(shopDomain);

      // Issue #1
      const first = ledger.issueDocumentAtomic({
        shopDomain,
        docType: 'INVOICE',
        shopifyOrderId: 'ord-1',
        buildDocument: (num) => buildValidDoc(shopDomain, num, 50),
      });
      expect(first.record.seqNumber).toBe(1);

      // Attempt invalid invoice (bad IBAN) -> must fail and NOT consume #2!
      expect(() =>
        ledger.issueDocumentAtomic({
          shopDomain,
          docType: 'INVOICE',
          shopifyOrderId: 'ord-bad',
          buildDocument: (num) => {
            const d = buildValidDoc(shopDomain, num, 50);
            d.paymentMeans.iban = 'DE00INVALID000000';
            return d;
          },
        }),
      ).toThrow(/validation failed/i);

      // Record cancelled & draft orders -> zero sequence consumed & zero quota
      ledger.recordNonBillableOrder({
        shopDomain,
        shopifyOrderId: 'ord-cancelled-1',
        status: 'cancelled',
        reason: 'Customer cancelled',
        issueDate: '2026-12-26',
      });
      ledger.recordNonBillableOrder({
        shopDomain,
        shopifyOrderId: 'ord-draft-2',
        status: 'draft',
        reason: 'Draft order',
        issueDate: '2026-12-26',
      });

      // Next valid invoice MUST be #2 (zero gap!)
      const second = ledger.issueDocumentAtomic({
        shopDomain,
        docType: 'INVOICE',
        shopifyOrderId: 'ord-2',
        buildDocument: (num) => buildValidDoc(shopDomain, num, 75),
      });
      expect(second.record.seqNumber).toBe(2);
      expect(second.record.invoiceNumber).toBe('RE-2026-000002');

      const usage = ledger.getMonthlyUsage(shopDomain, '2026-12');
      expect(usage.billableDocsCount).toBe(2);
      expect(usage.nonBillableSkippedCount).toBe(2);

      const audit = ledger.verifyAuditChain(shopDomain);
      expect(audit.valid).toBe(true);
    } finally {
      ledger.close();
    }
  });

  it('enforces SQLite GoBD immutability triggers and detects offline database tampering via SHA-256 chain', () => {
    const dbPath = createTempDbPath();
    const shopDomain = 'immutability-shop.myshopify.com';
    const ledger = new GoBDLedger(dbPath);

    try {
      ledger.ensureShop(shopDomain);
      const r1 = ledger.issueDocumentAtomic({
        shopDomain,
        docType: 'INVOICE',
        buildDocument: (num) => buildValidDoc(shopDomain, num, 100),
      });
      ledger.issueDocumentAtomic({
        shopDomain,
        docType: 'INVOICE',
        buildDocument: (num) => buildValidDoc(shopDomain, num, 200),
      });

      // Direct SQL mutation must be rejected by GoBD SQLite triggers
      const rawDb = new DatabaseSync(dbPath);
      try {
        expect(() =>
          rawDb
            .prepare('UPDATE invoices SET gross_total_cents = 1 WHERE id = ?')
            .run(r1.record.id),
        ).toThrow(/GoBD compliance violation/i);

        expect(() =>
          rawDb.prepare('DELETE FROM invoices WHERE id = ?').run(r1.record.id),
        ).toThrow(/GoBD compliance violation/i);

        // Simulate malicious offline tamper after dropping trigger -> SHA-256 chain MUST catch it!
        rawDb.exec('DROP TRIGGER trg_invoices_immutable_update;');
        rawDb
          .prepare('UPDATE invoices SET gross_total_cents = 999999 WHERE id = ?')
          .run(r1.record.id);
      } finally {
        rawDb.close();
      }

      const verifyAfterTamper = ledger.verifyAuditChain(shopDomain);
      expect(verifyAfterTamper.valid).toBe(false);
      expect(verifyAfterTamper.hashMismatches.length).toBeGreaterThan(0);
    } finally {
      ledger.close();
    }
  });

  it('issues 50 truly parallel OS-level worker-thread invoices (5 threads x 10) with 0 gaps, 0 duplicates, and valid SHA-256 chain', async () => {
    const dbPath = createTempDbPath();
    const shopDomain = 'mt-worker-shop.myshopify.com';
    const setupLedger = new GoBDLedger(dbPath);
    setupLedger.ensureShop(shopDomain);
    setupLedger.close();

    const ledgerDistUrl = pathToFileURL(
      path.resolve(process.cwd(), 'dist', 'compliance', 'ledger.js'),
    ).href;
    const moneyDistUrl = pathToFileURL(
      path.resolve(process.cwd(), 'dist', 'einvoice', 'money.js'),
    ).href;

    const workerScript = `
      const { parentPort, workerData } = require('node:worker_threads');
      (async () => {
        const { GoBDLedger, createDefaultShopSettings } = await import(workerData.ledgerDistUrl);
        const { calculateInvoiceTotals, computeLineTotalCents } = await import(workerData.moneyDistUrl);
        const ledger = new GoBDLedger(workerData.dbPath);
        const shop = createDefaultShopSettings(workerData.shopDomain);
        const issued = [];
        try {
          for (let i = 0; i < workerData.count; i++) {
            const idx = workerData.workerId * 100 + i;
            const lines = [{
              id: '1',
              name: 'Parallel Order Item ' + idx,
              quantity: 1,
              unitCode: 'C62',
              netUnitPrice: 100 + i,
              lineTotalCents: computeLineTotalCents({ quantity: 1, netUnitPrice: 100 + i }),
              vatCategoryCode: 'S',
              vatRatePercent: 19,
            }];
            const calc = calculateInvoiceTotals({ lines, language: 'de' });
            const res = ledger.issueDocumentAtomic({
              shopDomain: workerData.shopDomain,
              docType: 'INVOICE',
              shopifyOrderId: 'mt-ord-' + idx,
              buildDocument: (num) => ({
                invoiceNumber: num,
                issueDate: '2026-12-26',
                typeCode: '380',
                currencyCode: 'EUR',
                dueDate: '2027-01-09',
                buyerReference: 'REF-' + num,
                deliveryDate: '2026-12-26',
                seller: shop.seller,
                buyer: {
                  name: 'Worker GmbH',
                  vatId: 'DE298765432',
                  address: { line1: 'Str. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
                  electronicAddress: { schemeId: 'EM', value: 'ap@worker.de' },
                },
                paymentMeans: {
                  typeCode: '58',
                  paymentReference: num,
                  iban: shop.iban,
                  bic: shop.bic,
                  accountName: shop.accountName,
                },
                lines,
                taxBreakdowns: calc.taxBreakdowns,
                totals: calc.totals,
                language: 'de',
                taxRegime: 'DOMESTIC',
              }),
            });
            issued.push({ seq: res.record.seqNumber, num: res.record.invoiceNumber });
          }
          parentPort.postMessage({ ok: true, issued });
        } finally {
          ledger.close();
        }
      })().catch((err) => {
        parentPort.postMessage({ ok: false, error: err.stack || err.message });
      });
    `;

    const workers = Array.from({ length: 5 }, (_, workerId) =>
      new Promise<Array<{ seq: number; num: string }>>((resolve, reject) => {
        const w = new Worker(workerScript, {
          eval: true,
          workerData: {
            workerId,
            count: 10,
            dbPath,
            shopDomain,
            ledgerDistUrl,
            moneyDistUrl,
          },
        });
        w.on('message', (msg: { ok: boolean; issued?: Array<{ seq: number; num: string }>; error?: string }) => {
          if (msg.ok && msg.issued) resolve(msg.issued);
          else reject(new Error(msg.error || 'Worker failed'));
        });
        w.on('error', reject);
      }),
    );

    const batches = await Promise.all(workers);
    const all = batches.flat();
    expect(all).toHaveLength(50);

    const seqs = all.map((x) => x.seq).sort((a, b) => a - b);
    const uniqueNums = new Set(all.map((x) => x.num));
    expect(uniqueNums.size).toBe(50);
    expect(seqs).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));

    const verifyLedger = new GoBDLedger(dbPath);
    try {
      const audit = verifyLedger.verifyAuditChain(shopDomain);
      expect(audit.valid).toBe(true);
      expect(audit.totalRecords).toBe(50);
      expect(audit.sequenceGaps).toEqual([]);
      expect(audit.hashMismatches).toEqual([]);
    } finally {
      verifyLedger.close();
    }
  });
});
