import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  InvoiceDocument,
  InvoiceTypeCode,
  PlanTier,
  ShopSettings,
  TaxRegime,
  ValidationResult,
} from '../types/invoice.js';
import { generateCiiXml } from '../einvoice/cii-generator.js';
import { validateInvoiceDocument, validateCiiXml } from '../einvoice/validator.js';
import type { ViesCacheStore, ViesVerificationResult } from './vies.js';

export type LedgerDocType = 'INVOICE' | 'CREDIT_NOTE';

export interface LedgerInvoiceRecord {
  id: string;
  shopDomain: string;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
  shopifyRefundId: string | null;
  docType: LedgerDocType;
  typeCode: InvoiceTypeCode;
  fiscalYear: number;
  seqNumber: number;
  invoiceNumber: string;
  status: 'FINALIZED';
  countsTowardQuota: boolean;
  issueDate: string;
  currency: string;
  netTotalCents: number;
  taxTotalCents: number;
  grossTotalCents: number;
  buyerName: string;
  buyerCountry: string;
  buyerVatId: string | null;
  taxRegime: TaxRegime;
  document: InvoiceDocument;
  xrechnungXml: string;
  facturxXml: string;
  validationReport: ValidationResult;
  prevHash: string;
  recordHash: string;
  createdAt: string;
}

export interface NonBillableOrderRecord {
  id: string;
  shopDomain: string;
  shopifyOrderId: string;
  shopifyOrderName: string | null;
  status: string;
  reason: string;
  countsTowardQuota: false;
  createdAt: string;
}

export interface AuditChainVerification {
  valid: boolean;
  shopDomain: string;
  totalRecords: number;
  invoiceCount: number;
  creditNoteCount: number;
  sequenceGaps: string[];
  hashMismatches: string[];
  latestHash: string;
}

export interface MonthlyUsageSummary {
  shopDomain: string;
  yearMonth: string; // YYYY-MM
  billableDocsCount: number;
  nonBillableSkippedCount: number;
}

export interface AuditLogEntry {
  id: number;
  shopDomain: string;
  eventType: string;
  entityId: string | null;
  payloadJson: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export function createDefaultShopSettings(shopDomain: string): ShopSettings {
  return {
    shopDomain,
    plan: 'growth',
    isDevStore: true,
    seller: {
      sellerId: 'SELLER-DE-001',
      name: 'Nordlicht Commerce GmbH',
      tradingName: 'Nordlicht Store Berlin',
      legalRegistrationId: 'HRB 248910 B, Amtsgericht Charlottenburg',
      vatId: 'DE312456789',
      taxRegistrationId: '30/248/91024',
      additionalLegalInfo:
        'Nordlicht Commerce GmbH, Geschäftsführer: Lukas Weber, Sitz: Berlin, HRB 248910 B',
      address: {
        line1: 'Torstraße 142',
        city: 'Berlin',
        postalCode: '10119',
        countryCode: 'DE',
      },
      contact: {
        name: 'Buchhaltung / Accounting',
        phone: '+49 30 55571234',
        email: 'billing@nordlicht-commerce.de',
      },
      electronicAddress: {
        schemeId: 'EM',
        value: 'billing@nordlicht-commerce.de',
      },
    },
    iban: 'DE89370400440532013000',
    bic: 'COBADEFFXXX',
    accountName: 'Nordlicht Commerce GmbH',
    invoicePrefix: 'RE',
    creditNotePrefix: 'GS',
    defaultLanguage: 'de',
    chartOfAccounts: 'SKR03',
    datevConsultantNumber: 123456,
    datevClientNumber: 10001,
    defaultPaymentTermsDays: 14,
    isSmallBusinessExempt: false,
    issueOnOrderCreate: false,
    installedAt: new Date().toISOString(),
    uninstalledAt: null,
  };
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function computeInvoiceRecordHash(params: {
  prevHash: string;
  shopDomain: string;
  docType: LedgerDocType;
  fiscalYear: number;
  seqNumber: number;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  netTotalCents: number;
  taxTotalCents: number;
  grossTotalCents: number;
  facturxXml: string;
}): string {
  const xmlDigest = sha256Hex(params.facturxXml);
  const payload = [
    params.prevHash,
    params.shopDomain,
    params.docType,
    String(params.fiscalYear),
    String(params.seqNumber),
    params.invoiceNumber,
    params.issueDate,
    params.currency,
    String(params.netTotalCents),
    String(params.taxTotalCents),
    String(params.grossTotalCents),
    xmlDigest,
  ].join('|');
  return sha256Hex(payload);
}

function sleepSyncMs(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  const ia = new Int32Array(sab);
  Atomics.wait(ia, 0, 0, ms);
}

/**
 * GoBD-compliant Immutable SQLite WAL Ledger.
 * - Gapless sequential numbering per (shop, doc_type, fiscal_year) via atomic BEGIN IMMEDIATE transactions.
 * - Cryptographic SHA-256 hash chain across finalized records + SQLite triggers enforcing immutability.
 * - Explicit zero-quota tracking for cancelled/draft/test orders.
 */
export class GoBDLedger {
  private readonly db: DatabaseSync;
  public readonly databasePath: string;

  constructor(databasePath: string) {
    this.databasePath = databasePath;
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.db = new DatabaseSync(databasePath);
    this.configurePragmas();
    this.initializeSchema();
  }

  private configurePragmas(): void {
    // CRITICAL: Set busy_timeout FIRST so concurrent OS threads/processes wait cleanly instead of failing immediately
    this.db.exec('PRAGMA busy_timeout = 15000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (this.databasePath !== ':memory:') {
      this.execWithBusyRetry(() => {
        const current = this.db.prepare('PRAGMA journal_mode;').get() as
          | { journal_mode?: string }
          | undefined;
        if (String(current?.journal_mode ?? '').toLowerCase() !== 'wal') {
          this.db.exec('PRAGMA journal_mode = WAL;');
        }
      });
    }
    this.db.exec('PRAGMA synchronous = FULL;');
  }

  private execWithBusyRetry<T>(fn: () => T): T {
    const maxAttempts = 60;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return fn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isBusy =
          /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked/i.test(
            msg,
          );
        if (isBusy && attempt < maxAttempts - 1) {
          sleepSyncMs(Math.min(5 + attempt * 2, 40));
          continue;
        }
        throw err;
      }
    }
    throw new Error('SQLite busy retry exhausted');
  }

  private initializeSchema(): void {
    this.execWithBusyRetry(() => {
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS shops (
        shop_domain TEXT PRIMARY KEY,
        settings_json TEXT NOT NULL,
        plan TEXT NOT NULL DEFAULT 'free',
        is_dev_store INTEGER NOT NULL DEFAULT 0,
        installed_at TEXT NOT NULL,
        uninstalled_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS number_sequences (
        shop_domain TEXT NOT NULL,
        doc_type TEXT NOT NULL CHECK (doc_type IN ('INVOICE', 'CREDIT_NOTE')),
        fiscal_year INTEGER NOT NULL,
        last_seq INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (shop_domain, doc_type, fiscal_year)
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        ledger_pos INTEGER NOT NULL,
        shop_domain TEXT NOT NULL,
        shopify_order_id TEXT,
        shopify_order_name TEXT,
        shopify_refund_id TEXT,
        doc_type TEXT NOT NULL CHECK (doc_type IN ('INVOICE', 'CREDIT_NOTE')),
        type_code TEXT NOT NULL,
        fiscal_year INTEGER NOT NULL,
        seq_number INTEGER NOT NULL,
        invoice_number TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'FINALIZED',
        counts_toward_quota INTEGER NOT NULL DEFAULT 1,
        issue_date TEXT NOT NULL,
        year_month TEXT NOT NULL,
        currency TEXT NOT NULL,
        net_total_cents INTEGER NOT NULL,
        tax_total_cents INTEGER NOT NULL,
        gross_total_cents INTEGER NOT NULL,
        buyer_name TEXT NOT NULL,
        buyer_country TEXT NOT NULL,
        buyer_vat_id TEXT,
        tax_regime TEXT NOT NULL,
        canonical_json TEXT NOT NULL,
        xrechnung_xml TEXT NOT NULL,
        facturx_xml TEXT NOT NULL,
        validation_report_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        record_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (shop_domain, doc_type, fiscal_year, seq_number),
        UNIQUE (shop_domain, invoice_number),
        UNIQUE (shop_domain, ledger_pos)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_order_idempotent
        ON invoices(shop_domain, shopify_order_id)
        WHERE doc_type = 'INVOICE' AND shopify_order_id IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_refund_idempotent
        ON invoices(shop_domain, shopify_refund_id)
        WHERE doc_type = 'CREDIT_NOTE' AND shopify_refund_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_invoices_shop_month
        ON invoices(shop_domain, year_month, counts_toward_quota);

      -- GoBD Database-Level Immutability Triggers: finalized invoices can never be modified or deleted!
      CREATE TRIGGER IF NOT EXISTS trg_invoices_immutable_update
        BEFORE UPDATE ON invoices
      BEGIN
        SELECT RAISE(ABORT, 'GoBD compliance violation: finalized invoice records are immutable');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_invoices_immutable_delete
        BEFORE DELETE ON invoices
      BEGIN
        SELECT RAISE(ABORT, 'GoBD compliance violation: finalized invoice records cannot be deleted; issue a Credit Note (381)');
      END;

      CREATE TABLE IF NOT EXISTS non_billable_orders (
        id TEXT PRIMARY KEY,
        shop_domain TEXT NOT NULL,
        shopify_order_id TEXT NOT NULL,
        shopify_order_name TEXT,
        status TEXT NOT NULL,
        reason TEXT NOT NULL,
        customer_email TEXT,
        counts_toward_quota INTEGER NOT NULL DEFAULT 0,
        year_month TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (shop_domain, shopify_order_id)
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_domain TEXT NOT NULL,
        event_type TEXT NOT NULL,
        entity_id TEXT,
        payload_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        entry_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS vies_cache (
        vat_id TEXT PRIMARY KEY,
        result_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS gdpr_requests (
        id TEXT PRIMARY KEY,
        shop_domain TEXT NOT NULL,
        topic TEXT NOT NULL,
        customer_id TEXT,
        customer_email TEXT,
        status TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    });
  }

  close(): void {
    this.db.close();
  }

  /**
   * Execute a synchronous callback inside an atomic SQLite BEGIN IMMEDIATE transaction
   * with automatic retry on SQLITE_BUSY / SQLITE_LOCKED for high multi-connection concurrency.
   */
  private runImmediateTx<T>(fn: () => T): T {
    const maxAttempts = 60;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let txOpen = false;
      try {
        this.db.exec('BEGIN IMMEDIATE;');
        txOpen = true;
        const result = fn();
        this.db.exec('COMMIT;');
        txOpen = false;
        return result;
      } catch (err) {
        if (txOpen) {
          try {
            this.db.exec('ROLLBACK;');
          } catch {
            // ignore rollback failure if connection auto-rolled back
          }
        }
        const msg = err instanceof Error ? err.message : String(err);
        const isBusy =
          /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked/i.test(
            msg,
          );
        if (isBusy && attempt < maxAttempts - 1) {
          sleepSyncMs(Math.min(5 + attempt * 2, 40));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Failed to acquire SQLite IMMEDIATE lock after max retries');
  }

  // --- Shop Management ---

  upsertShop(settings: ShopSettings): ShopSettings {
    const now = new Date().toISOString();
    this.runImmediateTx(() => {
      this.db
        .prepare(
          `INSERT INTO shops (shop_domain, settings_json, plan, is_dev_store, installed_at, uninstalled_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(shop_domain) DO UPDATE SET
             settings_json = excluded.settings_json,
             plan = excluded.plan,
             is_dev_store = excluded.is_dev_store,
             uninstalled_at = excluded.uninstalled_at,
             updated_at = excluded.updated_at`,
        )
        .run(
          settings.shopDomain,
          JSON.stringify(settings),
          settings.plan,
          settings.isDevStore ? 1 : 0,
          settings.installedAt || now,
          settings.uninstalledAt ?? null,
          now,
        );
    });
    return settings;
  }

  getShop(shopDomain: string): ShopSettings | undefined {
    const row = this.db
      .prepare('SELECT settings_json FROM shops WHERE shop_domain = ?')
      .get(shopDomain) as { settings_json?: string } | undefined;
    if (!row?.settings_json) return undefined;
    return JSON.parse(row.settings_json) as ShopSettings;
  }

  ensureShop(shopDomain: string): ShopSettings {
    const existing = this.getShop(shopDomain);
    if (existing) return existing;
    return this.upsertShop(createDefaultShopSettings(shopDomain));
  }

  updateShopPlan(
    shopDomain: string,
    plan: PlanTier,
    billingSubscriptionId?: string,
    billingStatus?: string,
  ): ShopSettings {
    const shop = this.ensureShop(shopDomain);
    const updated: ShopSettings = {
      ...shop,
      plan,
      billingSubscriptionId: billingSubscriptionId ?? shop.billingSubscriptionId,
      billingStatus: billingStatus ?? shop.billingStatus,
    };
    this.upsertShop(updated);
    this.appendAuditEvent(shopDomain, 'PLAN_UPDATED', billingSubscriptionId ?? null, {
      plan,
      billingStatus,
    });
    return updated;
  }

  markShopUninstalled(shopDomain: string): void {
    const shop = this.getShop(shopDomain);
    if (!shop) return;
    const now = new Date().toISOString();
    const updated: ShopSettings = {
      ...shop,
      accessToken: undefined,
      uninstalledAt: now,
    };
    this.upsertShop(updated);
    this.appendAuditEvent(shopDomain, 'APP_UNINSTALLED', shopDomain, {
      uninstalledAt: now,
    });
  }

  // --- GoBD Audit Log ---

  appendAuditEvent(
    shopDomain: string,
    eventType: string,
    entityId: string | null,
    payload: Record<string, unknown>,
  ): void {
    this.runImmediateTx(() => {
      this.appendAuditEventInTx(shopDomain, eventType, entityId, payload);
    });
  }

  private appendAuditEventInTx(
    shopDomain: string,
    eventType: string,
    entityId: string | null,
    payload: Record<string, unknown>,
  ): void {
    const last = this.db
      .prepare(
        'SELECT entry_hash FROM audit_log WHERE shop_domain = ? ORDER BY id DESC LIMIT 1',
      )
      .get(shopDomain) as { entry_hash?: string } | undefined;
    const prevHash = last?.entry_hash ?? 'GENESIS';
    const createdAt = new Date().toISOString();
    const payloadJson = JSON.stringify(payload);
    const entryHash = sha256Hex(
      `${prevHash}|${shopDomain}|${eventType}|${entityId ?? ''}|${payloadJson}|${createdAt}`,
    );
    this.db
      .prepare(
        `INSERT INTO audit_log (shop_domain, event_type, entity_id, payload_json, prev_hash, entry_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(shopDomain, eventType, entityId, payloadJson, prevHash, entryHash, createdAt);
  }

  listAuditLogs(shopDomain: string, limit = 50): AuditLogEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, shop_domain, event_type, entity_id, payload_json, prev_hash, entry_hash, created_at
         FROM audit_log WHERE shop_domain = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(shopDomain, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      shopDomain: String(r.shop_domain),
      eventType: String(r.event_type),
      entityId: r.entity_id ? String(r.entity_id) : null,
      payloadJson: String(r.payload_json),
      prevHash: String(r.prev_hash),
      entryHash: String(r.entry_hash),
      createdAt: String(r.created_at),
    }));
  }

  // --- Non-Billable Orders (Cancelled / Draft / Test — ZERO Quota & ZERO Sequence Gap) ---

  recordNonBillableOrder(params: {
    shopDomain: string;
    shopifyOrderId: string;
    shopifyOrderName?: string;
    status: string;
    reason: string;
    customerEmail?: string;
    issueDate?: string;
  }): NonBillableOrderRecord {
    const now = new Date().toISOString();
    const yearMonth = (params.issueDate ?? now).slice(0, 7);
    const id = crypto.randomUUID();

    this.runImmediateTx(() => {
      this.db
        .prepare(
          `INSERT INTO non_billable_orders
            (id, shop_domain, shopify_order_id, shopify_order_name, status, reason, customer_email, counts_toward_quota, year_month, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
           ON CONFLICT(shop_domain, shopify_order_id) DO UPDATE SET
             status = excluded.status,
             reason = excluded.reason`,
        )
        .run(
          id,
          params.shopDomain,
          params.shopifyOrderId,
          params.shopifyOrderName ?? null,
          params.status,
          params.reason,
          params.customerEmail ?? null,
          yearMonth,
          now,
        );

      this.appendAuditEventInTx(
        params.shopDomain,
        'NON_BILLABLE_ORDER_SKIPPED',
        params.shopifyOrderId,
        {
          status: params.status,
          reason: params.reason,
          countsTowardQuota: false,
        },
      );
    });

    return {
      id,
      shopDomain: params.shopDomain,
      shopifyOrderId: params.shopifyOrderId,
      shopifyOrderName: params.shopifyOrderName ?? null,
      status: params.status,
      reason: params.reason,
      countsTowardQuota: false,
      createdAt: now,
    };
  }

  getMonthlyUsage(shopDomain: string, yearMonth?: string): MonthlyUsageSummary {
    const ym = yearMonth ?? new Date().toISOString().slice(0, 7);
    const billableRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM invoices
         WHERE shop_domain = ? AND year_month = ? AND counts_toward_quota = 1`,
      )
      .get(shopDomain, ym) as { cnt?: number } | undefined;

    const skippedRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM non_billable_orders
         WHERE shop_domain = ? AND year_month = ?`,
      )
      .get(shopDomain, ym) as { cnt?: number } | undefined;

    return {
      shopDomain,
      yearMonth: ym,
      billableDocsCount: Number(billableRow?.cnt ?? 0),
      nonBillableSkippedCount: Number(skippedRow?.cnt ?? 0),
    };
  }

  // --- Atomic GoBD Gapless Sequential Issuance ---

  /**
   * Atomically validates EN 16931 compliance, allocates the next gapless sequential invoice/credit-note number,
   * generates both XRechnung 3.0.2 and ZUGFeRD 2.3 / Factur-X XMLs, computes the SHA-256 chain hash,
   * and commits immutably inside a single SQLite BEGIN IMMEDIATE transaction.
   *
   * Guarantee: If validation or any check fails, transaction rolls back and ZERO sequence gaps are created.
   */
  issueDocumentAtomic(params: {
    shopDomain: string;
    docType: LedgerDocType;
    buildDocument: (allocatedNumber: string) => InvoiceDocument;
    shopifyOrderId?: string;
    shopifyOrderName?: string;
    shopifyRefundId?: string;
    countsTowardQuota?: boolean;
    prefixOverride?: string;
  }): { record: LedgerInvoiceRecord; created: boolean } {
    return this.runImmediateTx(() => {
      const shop = this.getShop(params.shopDomain) ?? createDefaultShopSettings(params.shopDomain);

      // 1. Idempotency check inside the lock
      if (params.docType === 'INVOICE' && params.shopifyOrderId) {
        const existingRow = this.db
          .prepare(
            `SELECT * FROM invoices WHERE shop_domain = ? AND doc_type = 'INVOICE' AND shopify_order_id = ?`,
          )
          .get(params.shopDomain, params.shopifyOrderId) as
          | Record<string, unknown>
          | undefined;
        if (existingRow) {
          return { record: this.mapInvoiceRow(existingRow), created: false };
        }
      }
      if (params.docType === 'CREDIT_NOTE' && params.shopifyRefundId) {
        const existingRow = this.db
          .prepare(
            `SELECT * FROM invoices WHERE shop_domain = ? AND doc_type = 'CREDIT_NOTE' AND shopify_refund_id = ?`,
          )
          .get(params.shopDomain, params.shopifyRefundId) as
          | Record<string, unknown>
          | undefined;
        if (existingRow) {
          return { record: this.mapInvoiceRow(existingRow), created: false };
        }
      }

      // 2. Peek tentative draft to extract fiscal year & validate before committing sequence
      const previewDoc = params.buildDocument('PREVIEW-PENDING');
      const fiscalYear = Number(previewDoc.issueDate.slice(0, 4));
      if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) {
        throw new Error(`Invalid issueDate fiscal year in "${previewDoc.issueDate}"`);
      }

      // 3. Allocate next gapless sequence number inside BEGIN IMMEDIATE lock
      const seqRow = this.db
        .prepare(
          `SELECT last_seq FROM number_sequences WHERE shop_domain = ? AND doc_type = ? AND fiscal_year = ?`,
        )
        .get(params.shopDomain, params.docType, fiscalYear) as
        | { last_seq?: number }
        | undefined;

      const nextSeq = Number(seqRow?.last_seq ?? 0) + 1;
      const prefix =
        params.prefixOverride ??
        (params.docType === 'CREDIT_NOTE'
          ? shop.creditNotePrefix || 'GS'
          : shop.invoicePrefix || 'RE');
      const invoiceNumber = `${prefix}-${fiscalYear}-${String(nextSeq).padStart(6, '0')}`;

      // 4. Build final canonical document with the allocated gapless number
      const finalDoc = params.buildDocument(invoiceNumber);

      // 5. Strict EN 16931 Validation (BOTH Domain & Generated XML) — rolls back transaction if invalid!
      const xrechnungDomainVal = validateInvoiceDocument(finalDoc, 'XRECHNUNG_3_0');
      if (!xrechnungDomainVal.valid) {
        const errMsg = xrechnungDomainVal.errors
          .map((e) => `[${e.code}] ${e.field}: ${e.message}`)
          .join('; ');
        throw new Error(`EN 16931 / XRechnung validation failed: ${errMsg}`);
      }

      const xrechnungXml = generateCiiXml(finalDoc, 'XRECHNUNG_3_0');
      const facturxXml = generateCiiXml(finalDoc, 'ZUGFERD_2_3_EN16931');

      const xrechnungXmlVal = validateCiiXml(xrechnungXml);
      if (!xrechnungXmlVal.valid) {
        const errMsg = xrechnungXmlVal.errors
          .map((e) => `[${e.code}] ${e.field}: ${e.message}`)
          .join('; ');
        throw new Error(`Generated XRechnung XML failed independent validation: ${errMsg}`);
      }

      const facturxXmlVal = validateCiiXml(facturxXml);
      if (!facturxXmlVal.valid) {
        const errMsg = facturxXmlVal.errors
          .map((e) => `[${e.code}] ${e.field}: ${e.message}`)
          .join('; ');
        throw new Error(`Generated Factur-X XML failed independent validation: ${errMsg}`);
      }

      // 6. Advance sequence table (only reachable when validation is 100% valid!)
      this.db
        .prepare(
          `INSERT INTO number_sequences (shop_domain, doc_type, fiscal_year, last_seq)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(shop_domain, doc_type, fiscal_year) DO UPDATE SET last_seq = excluded.last_seq`,
        )
        .run(params.shopDomain, params.docType, fiscalYear, nextSeq);

      // 7. Compute GoBD SHA-256 Hash Chain
      const lastLedgerRow = this.db
        .prepare(
          `SELECT ledger_pos, record_hash FROM invoices WHERE shop_domain = ? ORDER BY ledger_pos DESC LIMIT 1`,
        )
        .get(params.shopDomain) as
        | { ledger_pos?: number; record_hash?: string }
        | undefined;

      const ledgerPos = Number(lastLedgerRow?.ledger_pos ?? 0) + 1;
      const prevHash = lastLedgerRow?.record_hash ?? 'GENESIS';
      const recordHash = computeInvoiceRecordHash({
        prevHash,
        shopDomain: params.shopDomain,
        docType: params.docType,
        fiscalYear,
        seqNumber: nextSeq,
        invoiceNumber,
        issueDate: finalDoc.issueDate,
        currency: finalDoc.currencyCode,
        netTotalCents: finalDoc.totals.taxBasisTotalCents,
        taxTotalCents: finalDoc.totals.taxTotalCents,
        grossTotalCents: finalDoc.totals.grandTotalCents,
        facturxXml,
      });

      const docWithHash: InvoiceDocument = {
        ...finalDoc,
        gobdHash: recordHash,
      };

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const yearMonth = finalDoc.issueDate.slice(0, 7);
      const countsTowardQuota = params.countsTowardQuota !== false ? 1 : 0;

      this.db
        .prepare(
          `INSERT INTO invoices (
            id, ledger_pos, shop_domain, shopify_order_id, shopify_order_name, shopify_refund_id,
            doc_type, type_code, fiscal_year, seq_number, invoice_number, status, counts_toward_quota,
            issue_date, year_month, currency, net_total_cents, tax_total_cents, gross_total_cents,
            buyer_name, buyer_country, buyer_vat_id, tax_regime,
            canonical_json, xrechnung_xml, facturx_xml, validation_report_json,
            prev_hash, record_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FINALIZED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          ledgerPos,
          params.shopDomain,
          params.shopifyOrderId ?? null,
          params.shopifyOrderName ?? finalDoc.orderReference ?? null,
          params.shopifyRefundId ?? null,
          params.docType,
          finalDoc.typeCode,
          fiscalYear,
          nextSeq,
          invoiceNumber,
          countsTowardQuota,
          finalDoc.issueDate,
          yearMonth,
          finalDoc.currencyCode,
          finalDoc.totals.taxBasisTotalCents,
          finalDoc.totals.taxTotalCents,
          finalDoc.totals.grandTotalCents,
          finalDoc.buyer.name,
          finalDoc.buyer.address.countryCode,
          finalDoc.buyer.vatId ?? null,
          finalDoc.taxRegime,
          JSON.stringify(docWithHash),
          xrechnungXml,
          facturxXml,
          JSON.stringify(xrechnungDomainVal),
          prevHash,
          recordHash,
          createdAt,
        );

      this.appendAuditEventInTx(params.shopDomain, `${params.docType}_FINALIZED`, id, {
        invoiceNumber,
        seqNumber: nextSeq,
        fiscalYear,
        grossTotalCents: finalDoc.totals.grandTotalCents,
        recordHash,
      });

      const inserted = this.db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(id) as Record<string, unknown>;
      return { record: this.mapInvoiceRow(inserted), created: true };
    });
  }

  private mapInvoiceRow(row: Record<string, unknown>): LedgerInvoiceRecord {
    return {
      id: String(row.id),
      shopDomain: String(row.shop_domain),
      shopifyOrderId: row.shopify_order_id ? String(row.shopify_order_id) : null,
      shopifyOrderName: row.shopify_order_name ? String(row.shopify_order_name) : null,
      shopifyRefundId: row.shopify_refund_id ? String(row.shopify_refund_id) : null,
      docType: String(row.doc_type) as LedgerDocType,
      typeCode: String(row.type_code) as InvoiceTypeCode,
      fiscalYear: Number(row.fiscal_year),
      seqNumber: Number(row.seq_number),
      invoiceNumber: String(row.invoice_number),
      status: 'FINALIZED',
      countsTowardQuota: Number(row.counts_toward_quota) === 1,
      issueDate: String(row.issue_date),
      currency: String(row.currency),
      netTotalCents: Number(row.net_total_cents),
      taxTotalCents: Number(row.tax_total_cents),
      grossTotalCents: Number(row.gross_total_cents),
      buyerName: String(row.buyer_name),
      buyerCountry: String(row.buyer_country),
      buyerVatId: row.buyer_vat_id ? String(row.buyer_vat_id) : null,
      taxRegime: String(row.tax_regime) as TaxRegime,
      document: JSON.parse(String(row.canonical_json)) as InvoiceDocument,
      xrechnungXml: String(row.xrechnung_xml),
      facturxXml: String(row.facturx_xml),
      validationReport: JSON.parse(
        String(row.validation_report_json),
      ) as ValidationResult,
      prevHash: String(row.prev_hash),
      recordHash: String(row.record_hash),
      createdAt: String(row.created_at),
    };
  }

  getInvoiceById(id: string): LedgerInvoiceRecord | undefined {
    const row = this.db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapInvoiceRow(row) : undefined;
  }

  getInvoiceByShopifyOrderId(
    shopDomain: string,
    shopifyOrderId: string,
  ): LedgerInvoiceRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM invoices WHERE shop_domain = ? AND doc_type = 'INVOICE' AND shopify_order_id = ?`,
      )
      .get(shopDomain, shopifyOrderId) as Record<string, unknown> | undefined;
    return row ? this.mapInvoiceRow(row) : undefined;
  }

  listInvoices(
    shopDomain: string,
    options?: { fromDate?: string; toDate?: string; docType?: LedgerDocType; limit?: number },
  ): LedgerInvoiceRecord[] {
    const clauses = ['shop_domain = ?'];
    const params: Array<string | number> = [shopDomain];
    if (options?.fromDate) {
      clauses.push('issue_date >= ?');
      params.push(options.fromDate);
    }
    if (options?.toDate) {
      clauses.push('issue_date <= ?');
      params.push(options.toDate);
    }
    if (options?.docType) {
      clauses.push('doc_type = ?');
      params.push(options.docType);
    }
    const limit = options?.limit ?? 200;
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT * FROM invoices WHERE ${clauses.join(' AND ')} ORDER BY ledger_pos DESC LIMIT ?`,
      )
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => this.mapInvoiceRow(r));
  }

  listNonBillableOrders(shopDomain: string, limit = 50): NonBillableOrderRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM non_billable_orders WHERE shop_domain = ? ORDER BY created_at DESC LIMIT ?`,
      )
      .all(shopDomain, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      shopDomain: String(r.shop_domain),
      shopifyOrderId: String(r.shopify_order_id),
      shopifyOrderName: r.shopify_order_name ? String(r.shopify_order_name) : null,
      status: String(r.status),
      reason: String(r.reason),
      countsTowardQuota: false,
      createdAt: String(r.created_at),
    }));
  }

  /**
   * Full GoBD Audit Chain & Gapless Sequential Numbering Verifier.
   * Verifies:
   * 1. Zero gaps and zero duplicates in every (doc_type, fiscal_year) sequence (1, 2, ..., N).
   * 2. Continuous SHA-256 hash chaining (`prev_hash` links cleanly from GENESIS to head).
   * 3. Recomputed cryptographic SHA-256 digest matches stored `record_hash` (detects any offline tampering).
   */
  verifyAuditChain(shopDomain: string): AuditChainVerification {
    const rows = this.db
      .prepare(
        `SELECT * FROM invoices WHERE shop_domain = ? ORDER BY ledger_pos ASC`,
      )
      .all(shopDomain) as Array<Record<string, unknown>>;

    const sequenceGaps: string[] = [];
    const hashMismatches: string[] = [];
    const expectedSeqByBucket = new Map<string, number>();

    let expectedPrevHash = 'GENESIS';
    let invoiceCount = 0;
    let creditNoteCount = 0;

    for (const row of rows) {
      const docType = String(row.doc_type) as LedgerDocType;
      const fiscalYear = Number(row.fiscal_year);
      const seqNumber = Number(row.seq_number);
      const invoiceNumber = String(row.invoice_number);

      if (docType === 'INVOICE') invoiceCount += 1;
      else creditNoteCount += 1;

      // 1. Gapless check per (doc_type, fiscal_year)
      const bucketKey = `${docType}:${fiscalYear}`;
      const expectedSeq = (expectedSeqByBucket.get(bucketKey) ?? 0) + 1;
      if (seqNumber !== expectedSeq) {
        sequenceGaps.push(
          `${bucketKey}: expected seq ${expectedSeq}, found ${seqNumber} (${invoiceNumber})`,
        );
      }
      expectedSeqByBucket.set(bucketKey, seqNumber);

      // 2. Hash chain link check
      const storedPrevHash = String(row.prev_hash);
      const storedRecordHash = String(row.record_hash);
      if (storedPrevHash !== expectedPrevHash) {
        hashMismatches.push(
          `${invoiceNumber}: prev_hash mismatch (expected ${expectedPrevHash.slice(0, 12)}, got ${storedPrevHash.slice(0, 12)})`,
        );
      }

      // 3. Recompute SHA-256 record hash
      const recomputed = computeInvoiceRecordHash({
        prevHash: storedPrevHash,
        shopDomain,
        docType,
        fiscalYear,
        seqNumber,
        invoiceNumber,
        issueDate: String(row.issue_date),
        currency: String(row.currency),
        netTotalCents: Number(row.net_total_cents),
        taxTotalCents: Number(row.tax_total_cents),
        grossTotalCents: Number(row.gross_total_cents),
        facturxXml: String(row.facturx_xml),
      });

      if (recomputed !== storedRecordHash) {
        hashMismatches.push(
          `${invoiceNumber}: record_hash tampered (expected ${recomputed.slice(0, 12)}, stored ${storedRecordHash.slice(0, 12)})`,
        );
      }

      expectedPrevHash = storedRecordHash;
    }

    return {
      valid: sequenceGaps.length === 0 && hashMismatches.length === 0,
      shopDomain,
      totalRecords: rows.length,
      invoiceCount,
      creditNoteCount,
      sequenceGaps,
      hashMismatches,
      latestHash: expectedPrevHash,
    };
  }

  // --- GDPR Compliance Handlers (Shopify Mandatory Webhooks) ---

  handleCustomerDataRequest(params: {
    shopDomain: string;
    customerId?: string;
    customerEmail?: string;
    ordersRequested?: Array<string | number>;
  }): { requestId: string; matchedInvoices: Array<{ invoiceNumber: string; issueDate: string; grossTotalCents: number }> } {
    const requestId = crypto.randomUUID();
    const orderIds = new Set((params.ordersRequested ?? []).map(String));
    const allInvoices = this.listInvoices(params.shopDomain, { limit: 1000 });
    const matched = allInvoices.filter((inv) => {
      if (inv.shopifyOrderId && orderIds.has(inv.shopifyOrderId)) return true;
      if (params.customerEmail && inv.document.buyer.electronicAddress?.value === params.customerEmail) {
        return true;
      }
      if (params.customerId && inv.document.buyer.buyerId === params.customerId) {
        return true;
      }
      return false;
    });

    const summary = {
      matchedInvoiceCount: matched.length,
      invoiceNumbers: matched.map((m) => m.invoiceNumber),
    };

    this.runImmediateTx(() => {
      this.db
        .prepare(
          `INSERT INTO gdpr_requests (id, shop_domain, topic, customer_id, customer_email, status, summary_json, created_at)
           VALUES (?, ?, 'customers/data_request', ?, ?, 'FULFILLED', ?, ?)`,
        )
        .run(
          requestId,
          params.shopDomain,
          params.customerId ?? null,
          params.customerEmail ?? null,
          JSON.stringify(summary),
          new Date().toISOString(),
        );
      this.appendAuditEventInTx(
        params.shopDomain,
        'GDPR_CUSTOMERS_DATA_REQUEST',
        requestId,
        summary,
      );
    });

    return {
      requestId,
      matchedInvoices: matched.map((m) => ({
        invoiceNumber: m.invoiceNumber,
        issueDate: m.issueDate,
        grossTotalCents: m.grossTotalCents,
      })),
    };
  }

  handleCustomerRedact(params: {
    shopDomain: string;
    customerId?: string;
    customerEmail?: string;
    ordersToRedact?: Array<string | number>;
  }): { requestId: string; nonBillableRedacted: number; statutoryRetainedNotice: string } {
    const requestId = crypto.randomUUID();
    let nonBillableRedacted = 0;

    this.runImmediateTx(() => {
      if (params.customerEmail) {
        const res = this.db
          .prepare(
            `UPDATE non_billable_orders SET customer_email = '[REDACTED]'
             WHERE shop_domain = ? AND customer_email = ?`,
          )
          .run(params.shopDomain, params.customerEmail);
        nonBillableRedacted = Number(res.changes ?? 0);
      }

      const summary = {
        nonBillableRedacted,
        legalBasis:
          'Non-statutory customer PII redacted per GDPR Art. 17. Finalized tax invoices remain immutable under GDPR Art. 17(3)(b) & German AO § 147 / GoBD statutory retention.',
      };

      this.db
        .prepare(
          `INSERT INTO gdpr_requests (id, shop_domain, topic, customer_id, customer_email, status, summary_json, created_at)
           VALUES (?, ?, 'customers/redact', ?, ?, 'COMPLETED', ?, ?)`,
        )
        .run(
          requestId,
          params.shopDomain,
          params.customerId ?? null,
          '[REDACTED]',
          JSON.stringify(summary),
          new Date().toISOString(),
        );
      this.appendAuditEventInTx(
        params.shopDomain,
        'GDPR_CUSTOMERS_REDACT',
        requestId,
        summary,
      );
    });

    return {
      requestId,
      nonBillableRedacted,
      statutoryRetainedNotice:
        'Non-statutory PII redacted; finalized invoices retained immutably under GDPR Art. 17(3)(b) & German AO § 147 / GoBD.',
    };
  }

  handleShopRedact(shopDomain: string): { requestId: string; credentialsPurged: boolean } {
    const requestId = crypto.randomUUID();
    let credentialsPurged = false;

    this.runImmediateTx(() => {
      const existing = this.getShop(shopDomain);
      if (existing) {
        const redactedShop: ShopSettings = {
          ...existing,
          accessToken: undefined,
          uninstalledAt: existing.uninstalledAt ?? new Date().toISOString(),
        };
        this.db
          .prepare(
            `UPDATE shops SET settings_json = ?, uninstalled_at = ?, updated_at = ? WHERE shop_domain = ?`,
          )
          .run(
            JSON.stringify(redactedShop),
            redactedShop.uninstalledAt ?? new Date().toISOString(),
            new Date().toISOString(),
            shopDomain,
          );
        credentialsPurged = true;
      }

      this.db
        .prepare(`DELETE FROM non_billable_orders WHERE shop_domain = ?`)
        .run(shopDomain);

      const summary = {
        credentialsPurged,
        nonBillablePurged: true,
        legalNotice:
          'Shop OAuth tokens and transient order logs purged per Shopify shop/redact. Statutory archive notice logged.',
      };

      this.db
        .prepare(
          `INSERT INTO gdpr_requests (id, shop_domain, topic, customer_id, customer_email, status, summary_json, created_at)
           VALUES (?, ?, 'shop/redact', NULL, NULL, 'COMPLETED', ?, ?)`,
        )
        .run(requestId, shopDomain, JSON.stringify(summary), new Date().toISOString());

      this.appendAuditEventInTx(shopDomain, 'GDPR_SHOP_REDACT', requestId, summary);
    });

    return { requestId, credentialsPurged };
  }

  // --- SQLite-backed VIES Cache Store ---

  createViesCacheStore(): ViesCacheStore {
    return {
      get: (vatId: string): ViesVerificationResult | undefined => {
        const row = this.db
          .prepare('SELECT result_json, expires_at FROM vies_cache WHERE vat_id = ?')
          .get(vatId) as { result_json?: string; expires_at?: number } | undefined;
        if (!row?.result_json || !row.expires_at) return undefined;
        if (Date.now() > Number(row.expires_at)) {
          this.db.prepare('DELETE FROM vies_cache WHERE vat_id = ?').run(vatId);
          return undefined;
        }
        const parsed = JSON.parse(row.result_json) as ViesVerificationResult;
        return { ...parsed, source: 'CACHE' };
      },
      set: (vatId: string, result: ViesVerificationResult, ttlMs: number): void => {
        const expiresAt = Date.now() + ttlMs;
        this.db
          .prepare(
            `INSERT INTO vies_cache (vat_id, result_json, expires_at) VALUES (?, ?, ?)
             ON CONFLICT(vat_id) DO UPDATE SET result_json = excluded.result_json, expires_at = excluded.expires_at`,
          )
          .run(vatId, JSON.stringify(result), expiresAt);
      },
    };
  }
}
