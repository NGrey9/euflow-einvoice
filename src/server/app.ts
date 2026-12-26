import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type {
  ChartOfAccounts,
  InvoiceDocument,
  InvoiceLanguage,
  PlanTier,
  ShopSettings,
  VatCategoryCode,
} from '../types/invoice.js';
import { GoBDLedger } from '../compliance/ledger.js';
import { EuViesValidator } from '../compliance/vies.js';
import { generateDatevExtfCsv } from '../compliance/datev.js';
import {
  calculateInvoiceTotals,
  computeLineTotalCents,
  generatePdfA3Hybrid,
  mapShopifyRefundToCreditNote,
  validateCiiXml,
} from '../einvoice/index.js';
import {
  PLAN_DEFINITIONS,
  ShopifyWebhookProcessor,
  canExportDatev,
  checkPlanQuota,
  createShopifySubscription,
  verifyShopifyWebhookHmac,
} from '../shopify/index.js';
import { renderPolarisDashboardHtml } from './ui/dashboard.js';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

export interface CreateServerOptions {
  config: AppConfig;
  ledger?: GoBDLedger;
  vies?: EuViesValidator;
  billingFetchFn?: typeof fetch;
}

export interface ServerBundle {
  app: FastifyInstance;
  ledger: GoBDLedger;
  vies: EuViesValidator;
}

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_');
}

function sanitizeDocumentPrefix(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function createServer(options: CreateServerOptions): ServerBundle {
  const { config } = options;
  const ledger = options.ledger ?? new GoBDLedger(config.databasePath);
  const vies =
    options.vies ??
    new EuViesValidator({
      timeoutMs: config.viesTimeoutMs,
      cacheTtlMs: config.viesCacheTtlHours * 60 * 60 * 1000,
      liveEnabled: config.viesLiveEnabled,
      cache: ledger.createViesCacheStore(),
    });

  // Ensure default demo shop exists for immediate Admin UI readiness
  ledger.ensureShop(config.defaultShopDomain);

  const webhookProcessor = new ShopifyWebhookProcessor(ledger, vies);

  const app = Fastify({ logger: false });

  // Preserve exact raw bytes on JSON payloads for Shopify HMAC SHA-256 verification
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (req: FastifyRequest, body: Buffer, done) => {
      req.rawBody = body;
      if (body.length === 0) {
        done(null, {});
        return;
      }
      try {
        const parsed = JSON.parse(body.toString('utf8'));
        done(null, parsed);
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  // Health Check
  app.get('/health', async () => ({
    status: 'ok',
    service: 'euflow-einvoice',
    standards: ['EN 16931', 'XRechnung 3.0.2', 'ZUGFeRD 2.3', 'Factur-X PDF/A-3', 'GoBD', 'DATEV EXTF'],
    timestamp: new Date().toISOString(),
  }));

  // Shopify Polaris Admin Web UI
  app.get('/', async (_req, reply) => {
    reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Content-Security-Policy', "frame-ancestors https://*.myshopify.com https://admin.shopify.com 'self';")
      .send(renderPolarisDashboardHtml(config.defaultShopDomain));
  });

  // --- Shopify Webhook Dispatcher with Mandatory Real HMAC SHA-256 Verification ---
  const handleSignedWebhook = async (
    req: FastifyRequest,
    forcedTopic?: string,
  ): Promise<{ statusCode: number; body: Record<string, unknown> }> => {
    const hmacHeader = req.headers['x-shopify-hmac-sha256'] as string | undefined;
    const topic =
      forcedTopic ?? (req.headers['x-shopify-topic'] as string | undefined) ?? '';
    const shopDomain =
      (req.headers['x-shopify-shop-domain'] as string | undefined) ??
      ((req.body as Record<string, unknown> | undefined)?.shop_domain as string | undefined) ??
      config.defaultShopDomain;

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

    if (!verifyShopifyWebhookHmac(rawBody, hmacHeader, config.shopifyApiSecret)) {
      return {
        statusCode: 401,
        body: {
          ok: false,
          error: 'Invalid or missing X-Shopify-Hmac-Sha256 signature',
        },
      };
    }

    const outcome = await webhookProcessor.handleWebhook(topic, shopDomain, req.body);
    // Per Shopify Webhooks spec, always acknowledge valid HMAC deliveries with HTTP 200
    // (including QUOTA_EXCEEDED) so Shopify never retries 19x and auto-deletes the webhook subscription.
    return {
      statusCode: 200,
      body: outcome as unknown as Record<string, unknown>,
    };
  };

  // Unified Shopify App TOML webhook routes
  app.post('/webhooks/shopify', async (req, reply) => {
    const res = await handleSignedWebhook(req);
    return reply.code(res.statusCode).send(res.body);
  });

  app.post('/webhooks/compliance', async (req, reply) => {
    const res = await handleSignedWebhook(req);
    return reply.code(res.statusCode).send(res.body);
  });

  // Dedicated topic routes (also useful for direct Shopify Partner Dashboard configuration)
  const explicitTopics = [
    'orders/create',
    'orders/paid',
    'refunds/create',
    'app/uninstalled',
    'customers/data_request',
    'customers/redact',
    'shop/redact',
  ];
  for (const topic of explicitTopics) {
    app.post(`/webhooks/${topic}`, async (req, reply) => {
      const res = await handleSignedWebhook(req, topic);
      return reply.code(res.statusCode).send(res.body);
    });
  }

  // --- Admin REST APIs ---

  app.get('/api/shop', async (req) => {
    const q = req.query as { shop?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    const shop = ledger.ensureShop(shopDomain);
    const usage = ledger.getMonthlyUsage(shopDomain);
    const quota = checkPlanQuota(shop, usage);
    const auditChain = ledger.verifyAuditChain(shopDomain);
    return {
      shop: { ...shop, accessToken: undefined },
      usage,
      quota,
      auditChain,
      plans: PLAN_DEFINITIONS,
    };
  });

  app.put('/api/shop', async (req) => {
    const q = req.query as { shop?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    const existing = ledger.ensureShop(shopDomain);
    const patch = (req.body ?? {}) as Partial<ShopSettings>;

    // Security: strictly lock billing/auth/lifecycle fields from client tampering
    // (plan upgrades MUST go through Shopify Billing API callback, never PUT /api/shop).
    const updated: ShopSettings = {
      ...existing,
      ...(patch.iban !== undefined ? { iban: String(patch.iban).trim() } : {}),
      ...(patch.bic !== undefined ? { bic: String(patch.bic).trim() } : {}),
      ...(patch.accountName !== undefined
        ? { accountName: String(patch.accountName).trim() }
        : {}),
      invoicePrefix: sanitizeDocumentPrefix(
        patch.invoicePrefix,
        existing.invoicePrefix,
      ),
      creditNotePrefix: sanitizeDocumentPrefix(
        patch.creditNotePrefix,
        existing.creditNotePrefix,
      ),
      ...(patch.defaultLanguage === 'de' ||
      patch.defaultLanguage === 'fr' ||
      patch.defaultLanguage === 'en'
        ? { defaultLanguage: patch.defaultLanguage }
        : {}),
      ...(patch.chartOfAccounts === 'SKR03' || patch.chartOfAccounts === 'SKR04'
        ? { chartOfAccounts: patch.chartOfAccounts }
        : {}),
      ...(typeof patch.datevConsultantNumber === 'number' &&
      Number.isFinite(patch.datevConsultantNumber)
        ? { datevConsultantNumber: Math.trunc(patch.datevConsultantNumber) }
        : {}),
      ...(typeof patch.datevClientNumber === 'number' &&
      Number.isFinite(patch.datevClientNumber)
        ? { datevClientNumber: Math.trunc(patch.datevClientNumber) }
        : {}),
      ...(typeof patch.defaultPaymentTermsDays === 'number' &&
      Number.isFinite(patch.defaultPaymentTermsDays) &&
      patch.defaultPaymentTermsDays >= 0
        ? { defaultPaymentTermsDays: Math.trunc(patch.defaultPaymentTermsDays) }
        : {}),
      ...(typeof patch.isSmallBusinessExempt === 'boolean'
        ? { isSmallBusinessExempt: patch.isSmallBusinessExempt }
        : {}),
      ...(typeof patch.issueOnOrderCreate === 'boolean'
        ? { issueOnOrderCreate: patch.issueOnOrderCreate }
        : {}),
      // Immutable server-owned fields
      shopDomain,
      accessToken: existing.accessToken,
      plan: existing.plan,
      isDevStore: existing.isDevStore,
      billingSubscriptionId: existing.billingSubscriptionId,
      billingStatus: existing.billingStatus,
      installedAt: existing.installedAt,
      uninstalledAt: existing.uninstalledAt,
      seller: {
        ...existing.seller,
        ...(patch.seller ?? {}),
        address: {
          ...existing.seller.address,
          ...(patch.seller?.address ?? {}),
        },
        contact: {
          ...existing.seller.contact,
          ...(patch.seller?.contact ?? {}),
        },
        electronicAddress: {
          ...existing.seller.electronicAddress,
          ...(patch.seller?.electronicAddress ?? {}),
        },
      },
    };
    ledger.upsertShop(updated);
    return { ok: true, shop: { ...updated, accessToken: undefined } };
  });

  app.get('/api/invoices', async (req) => {
    const q = req.query as { shop?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    ledger.ensureShop(shopDomain);
    const invoices = ledger.listInvoices(shopDomain);
    const nonBillable = ledger.listNonBillableOrders(shopDomain);
    return {
      invoices: invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        docType: inv.docType,
        typeCode: inv.typeCode,
        seqNumber: inv.seqNumber,
        issueDate: inv.issueDate,
        currency: inv.currency,
        netTotalCents: inv.netTotalCents,
        taxTotalCents: inv.taxTotalCents,
        grossTotalCents: inv.grossTotalCents,
        buyerName: inv.buyerName,
        buyerCountry: inv.buyerCountry,
        buyerVatId: inv.buyerVatId,
        taxRegime: inv.taxRegime,
        recordHash: inv.recordHash,
        valid: inv.validationReport.valid,
      })),
      nonBillable,
    };
  });

  // Interactive Test Invoice Creator for Admin Dashboard
  app.post('/api/invoices/test', async (req, reply) => {
    const q = req.query as { shop?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    const shop = ledger.ensureShop(shopDomain);
    const usage = ledger.getMonthlyUsage(shopDomain);
    const quota = checkPlanQuota(shop, usage);
    if (!quota.allowed) {
      return reply.code(402).send({ error: quota.reason });
    }

    const body = (req.body ?? {}) as {
      scenario?: string;
      language?: InvoiceLanguage;
      buyerName?: string;
      buyerCountry?: string;
      buyerVatId?: string;
      buyerReference?: string;
      itemName?: string;
      unitPriceEur?: number;
      quantity?: number;
    };

    const scenario = body.scenario || 'DE_DOMESTIC';
    const lang: InvoiceLanguage = body.language || shop.defaultLanguage || 'de';
    const buyerCountry = (body.buyerCountry || 'DE').toUpperCase();
    const issueDate = new Date().toISOString().slice(0, 10);
    const dueDateDt = new Date();
    dueDateDt.setUTCDate(dueDateDt.getUTCDate() + shop.defaultPaymentTermsDays);
    const dueDate = dueDateDt.toISOString().slice(0, 10);

    let vatCategoryCode: VatCategoryCode = 'S';
    let vatRatePercent = 19;
    let taxRegime: InvoiceDocument['taxRegime'] = 'DOMESTIC';

    if (scenario === 'EU_REVERSE_CHARGE') {
      vatCategoryCode = 'AE';
      vatRatePercent = 0;
      taxRegime = 'REVERSE_CHARGE';
    } else if (scenario === 'EU_INTRA_GOODS') {
      vatCategoryCode = 'K';
      vatRatePercent = 0;
      taxRegime = 'INTRA_COMMUNITY';
    } else if (shop.isSmallBusinessExempt) {
      vatCategoryCode = 'E';
      vatRatePercent = 0;
      taxRegime = 'EXEMPT';
    }

    const qty = Math.max(1, Number(body.quantity ?? 1));
    const unitPrice = Math.max(0.01, Number(body.unitPriceEur ?? 100));
    const lineTotalCents = computeLineTotalCents({ quantity: qty, netUnitPrice: unitPrice });

    const lines = [
      {
        id: '1',
        name: body.itemName?.trim() || 'Industrial Smart Sensor Kit Pro',
        sellerItemId: 'SKU-EU-100',
        quantity: qty,
        unitCode: 'H87',
        netUnitPrice: unitPrice,
        lineTotalCents,
        vatCategoryCode,
        vatRatePercent,
      },
    ];

    const calc = calculateInvoiceTotals({ lines, language: lang });

    try {
      const { record } = ledger.issueDocumentAtomic({
        shopDomain,
        docType: 'INVOICE',
        countsTowardQuota: true,
        buildDocument: (allocatedNumber): InvoiceDocument => ({
          invoiceNumber: allocatedNumber,
          issueDate,
          typeCode: '380',
          currencyCode: 'EUR',
          dueDate,
          buyerReference: body.buyerReference?.trim() || `REF-${allocatedNumber}`,
          orderReference: `TEST-${allocatedNumber}`,
          paymentTermsDescription:
            lang === 'de'
              ? `Zahlbar innerhalb von ${shop.defaultPaymentTermsDays} Tagen ohne Abzug.`
              : lang === 'fr'
                ? `Payable sous ${shop.defaultPaymentTermsDays} jours net.`
                : `Payable within ${shop.defaultPaymentTermsDays} days net.`,
          deliveryDate: issueDate,
          seller: shop.seller,
          buyer: {
            name: body.buyerName?.trim() || 'Bavaria Tech Solutions GmbH',
            vatId: body.buyerVatId?.trim() || undefined,
            address: {
              line1: 'Maximilianstraße 35',
              city: buyerCountry === 'FR' ? 'Paris' : buyerCountry === 'NL' ? 'Amsterdam' : 'München',
              postalCode: buyerCountry === 'FR' ? '75008' : buyerCountry === 'NL' ? '1012AB' : '80539',
              countryCode: buyerCountry,
            },
            electronicAddress: {
              schemeId: 'EM',
              value: 'ap@buyer-demo.invalid',
            },
          },
          paymentMeans: {
            typeCode: '58',
            information: 'SEPA Credit Transfer',
            paymentReference: allocatedNumber,
            iban: shop.iban,
            accountName: shop.accountName,
            bic: shop.bic,
          },
          lines,
          taxBreakdowns: calc.taxBreakdowns,
          totals: calc.totals,
          language: lang,
          taxRegime,
        }),
      });
      return { ok: true, invoice: record };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Trigger Credit Note (TypeCode 381) directly from Admin UI
  app.post('/api/invoices/:id/credit-note', async (req, reply) => {
    const { id } = req.params as { id: string };
    const orig = ledger.getInvoiceById(id);
    if (!orig) {
      return reply.code(404).send({ error: 'Original invoice not found' });
    }
    if (orig.typeCode !== '380') {
      return reply.code(400).send({ error: 'Can only issue a Credit Note for an Invoice (TypeCode 380)' });
    }
    const { record } = ledger.issueDocumentAtomic({
      shopDomain: orig.shopDomain,
      docType: 'CREDIT_NOTE',
      shopifyOrderId: orig.shopifyOrderId ?? undefined,
      shopifyOrderName: orig.shopifyOrderName ?? undefined,
      countsTowardQuota: true,
      buildDocument: (allocatedNumber) =>
        mapShopifyRefundToCreditNote({
          refund: {
            id: `manual-${Date.now()}`,
            order_id: orig.shopifyOrderId ?? orig.id,
            created_at: new Date().toISOString(),
            note: `Full Credit Note for ${orig.invoiceNumber}`,
          },
          originalInvoice: orig.document,
          creditNoteNumber: allocatedNumber,
        }),
    });
    return { ok: true, invoice: record };
  });

  // Download XRechnung 3.0.2 XML
  app.get('/api/invoices/:id/xrechnung.xml', async (req, reply) => {
    const { id } = req.params as { id: string };
    const rec = ledger.getInvoiceById(id);
    if (!rec) return reply.code(404).send({ error: 'Invoice not found' });
    const safeFilename = sanitizeDownloadFilename(`${rec.invoiceNumber}_xrechnung.xml`);
    return reply
      .header('Content-Type', 'application/xml; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${safeFilename}"`)
      .send(rec.xrechnungXml);
  });

  // Download Factur-X / ZUGFeRD 2.3 XML
  app.get('/api/invoices/:id/facturx.xml', async (req, reply) => {
    const { id } = req.params as { id: string };
    const rec = ledger.getInvoiceById(id);
    if (!rec) return reply.code(404).send({ error: 'Invoice not found' });
    return reply
      .header('Content-Type', 'application/xml; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="factur-x.xml"`)
      .send(rec.facturxXml);
  });

  // Download ZUGFeRD 2.3 / Factur-X PDF/A-3 Hybrid
  app.get('/api/invoices/:id/zugferd.pdf', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = req.query as { lang?: InvoiceLanguage };
    const rec = ledger.getInvoiceById(id);
    if (!rec) return reply.code(404).send({ error: 'Invoice not found' });

    const lang: InvoiceLanguage =
      q.lang === 'de' || q.lang === 'fr' || q.lang === 'en'
        ? q.lang
        : rec.document.language;

    const generated = await generatePdfA3Hybrid(rec.document, {
      language: lang,
      facturXXml: rec.facturxXml,
    });
    const safeFilename = sanitizeDownloadFilename(`${rec.invoiceNumber}_zugferd_${lang}.pdf`);

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${safeFilename}"`)
      .send(Buffer.from(generated.pdfBytes));
  });

  // DATEV EXTF Accounting CSV Export (Growth Flat plan)
  app.get('/api/export/datev', async (req, reply) => {
    const q = req.query as {
      shop?: string;
      from?: string;
      to?: string;
      chart?: ChartOfAccounts;
    };
    const shopDomain = q.shop || config.defaultShopDomain;
    const shop = ledger.ensureShop(shopDomain);
    const entitlement = canExportDatev(shop);
    if (!entitlement.allowed) {
      return reply.code(403).send({ error: entitlement.reason });
    }

    const from = q.from || `${new Date().getUTCFullYear()}-01-01`;
    const to = q.to || `${new Date().getUTCFullYear()}-12-31`;
    const chart: ChartOfAccounts =
      q.chart === 'SKR04' || q.chart === 'SKR03' ? q.chart : shop.chartOfAccounts;

    const records = ledger.listInvoices(shopDomain, {
      fromDate: from,
      toDate: to,
      limit: 5000,
    });
    const docs = records.map((r) => r.document);
    const exportResult = generateDatevExtfCsv(docs, {
      chartOfAccounts: chart,
      consultantNumber: shop.datevConsultantNumber,
      clientNumber: shop.datevClientNumber,
      fiscalYearStart: `${from.slice(0, 4)}0101`,
      dateFrom: from.replace(/-/g, ''),
      dateTo: to.replace(/-/g, ''),
    });

    ledger.appendAuditEvent(shopDomain, 'DATEV_EXTF_EXPORTED', null, {
      chart,
      from,
      to,
      bookingRowCount: exportResult.bookingRowCount,
    });

    const safeDatevName = sanitizeDownloadFilename(exportResult.filename);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${safeDatevName}"`)
      .send(exportResult.csv);
  });

  // GoBD Audit Chain Verification Endpoint
  app.get('/api/audit/verify', async (req) => {
    const q = req.query as { shop?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    return ledger.verifyAuditChain(shopDomain);
  });

  // EU VIES VAT Validator Endpoint
  app.post('/api/vies/validate', async (req, reply) => {
    const body = (req.body ?? {}) as { vatId?: string };
    if (!body.vatId?.trim()) {
      return reply.code(400).send({ error: 'vatId is required' });
    }
    return vies.verifyVatId(body.vatId);
  });

  // Standalone EN 16931 XML Validator Endpoint
  app.post('/api/validator/xml', async (req, reply) => {
    const body = (req.body ?? {}) as { xml?: string };
    if (!body.xml?.trim()) {
      return reply.code(400).send({ error: 'xml is required' });
    }
    return validateCiiXml(body.xml);
  });

  // Shopify GraphQL Billing API Subscription Endpoint
  app.post('/api/billing/subscribe', async (req, reply) => {
    const body = (req.body ?? {}) as { shop?: string; plan?: PlanTier };
    const shopDomain = body.shop || config.defaultShopDomain;
    const planTier = body.plan;
    if (planTier !== 'starter' && planTier !== 'growth') {
      return reply.code(400).send({ error: 'Paid plan must be "starter" ($14) or "growth" ($29)' });
    }
    const shop = ledger.ensureShop(shopDomain);
    const sub = await createShopifySubscription({
      shop,
      planTier,
      appUrl: config.appUrl,
      apiVersion: config.shopifyApiVersion,
      fetchFn: options.billingFetchFn,
    });
    return sub;
  });

  app.get('/api/billing/callback', async (req) => {
    const q = req.query as { shop?: string; plan?: PlanTier; charge_id?: string };
    const shopDomain = q.shop || config.defaultShopDomain;
    const plan: PlanTier =
      q.plan === 'free' || q.plan === 'starter' || q.plan === 'growth'
        ? q.plan
        : 'starter';
    const updated = ledger.updateShopPlan(
      shopDomain,
      plan,
      q.charge_id,
      'ACTIVE',
    );
    return {
      ok: true,
      shopDomain,
      activePlan: updated.plan,
      subscriptionId: updated.billingSubscriptionId,
    };
  });

  return { app, ledger, vies };
}
