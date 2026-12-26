import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createServer } from '../src/server/app.js';
import { computeShopifyWebhookHmac } from '../src/shopify/hmac.js';
import { EuViesValidator, InMemoryViesCache } from '../src/compliance/vies.js';
import { extractFacturXXml, validateCiiXml } from '../src/einvoice/index.js';
import type { ShopifyOrderPayload, ShopifyRefundPayload } from '../src/types/invoice.js';

const tempDirs: string[] = [];

function createTestServer(opts?: { billingFetchFn?: typeof fetch }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'euflow-e2e-'));
  tempDirs.push(dir);
  const config = loadConfig({
    DATABASE_PATH: path.join(dir, 'e2e.sqlite'),
    SHOPIFY_API_SECRET: 'euflow_unit_hmac_secret_1234567890',
    DEFAULT_SHOP_DOMAIN: 'berlin-b2b.myshopify.com',
    APP_URL: 'http://127.0.0.1:3456',
    VIES_LIVE_ENABLED: 'true',
  });

  // Deterministic mocked VIES REST endpoint
  const mockViesFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const reqBody = JSON.parse(String(init?.body ?? '{}')) as {
      countryCode: string;
      vatNumber: string;
    };
    const isFrValid = reqBody.countryCode === 'FR' && reqBody.vatNumber === '40303265045';
    return {
      ok: true,
      status: 200,
      json: async () => ({
        valid: isFrValid,
        name: isFrValid ? 'ATELIER LUMIERE SAS' : '---',
        address: isFrValid ? 'PARIS, FRANCE' : '---',
        actionSucceed: true,
      }),
    };
  }) as unknown as typeof fetch;

  const vies = new EuViesValidator({
    liveEnabled: true,
    cache: new InMemoryViesCache(),
    fetchFn: mockViesFetch,
  });

  const bundle = createServer({
    config,
    vies,
    billingFetchFn: opts?.billingFetchFn,
  });

  return { ...bundle, config };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore transient cleanup lock
    }
  }
});

describe('Shopify App Server E2E: Real HMAC Webhooks, Auto Credit Note 381, Quota, Billing, GDPR & Downloads', () => {
  it('enforces real HMAC SHA-256 verification and rejects tampered/missing signatures with HTTP 401', async () => {
    const { app, ledger, config } = createTestServer();
    try {
      const payload = JSON.stringify({ id: 9001, name: '#9001' });

      // Missing HMAC -> 401
      const noHmac = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/paid',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': config.defaultShopDomain,
        },
        payload,
      });
      expect(noHmac.statusCode).toBe(401);

      // Tampered HMAC -> 401
      const badHmac = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/paid',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': config.defaultShopDomain,
          'x-shopify-hmac-sha256': computeShopifyWebhookHmac(payload, 'wrong_secret'),
        },
        payload,
      });
      expect(badHmac.statusCode).toBe(401);
    } finally {
      await app.close();
      ledger.close();
    }
  });

  it('processes orders/paid -> Reverse Charge Invoice 380 -> refunds/create -> Auto Credit Note 381, plus PDF/A-3 & DATEV downloads', async () => {
    const { app, ledger, config } = createTestServer();
    const shopDomain = config.defaultShopDomain;

    try {
      // 1. Cross-border DE -> FR B2B Shopify Order with valid VIES VAT ID
      const frOrder: ShopifyOrderPayload = {
        id: 77001,
        name: '#EU-1001',
        created_at: '2026-12-26T10:00:00Z',
        processed_at: '2026-12-26T10:00:00Z',
        financial_status: 'paid',
        currency: 'EUR',
        taxes_included: false,
        total_price: '520.00',
        email: 'compta@atelier-lumiere.fr',
        note_attributes: [
          { name: 'eu_vat_id', value: 'FR40303265045' },
          { name: 'supply_type', value: 'SERVICES' },
        ],
        billing_address: {
          company: 'Atelier Lumière SAS',
          address1: '18 Rue de Rivoli',
          city: 'Paris',
          zip: '75004',
          country_code: 'FR',
        },
        line_items: [
          {
            id: 11,
            title: 'B2B API Integration Suite',
            sku: 'EUFLOW-PRO',
            quantity: 2,
            price: '250.00',
          },
        ],
        shipping_lines: [
          {
            id: 22,
            title: 'Priority Onboarding',
            price: '20.00',
          },
        ],
      };

      const orderRaw = JSON.stringify(frOrder);
      const orderHmac = computeShopifyWebhookHmac(orderRaw, config.shopifyApiSecret);

      const orderResp = await app.inject({
        method: 'POST',
        url: '/webhooks/shopify',
        headers: {
          'content-type': 'application/json',
          'x-shopify-topic': 'orders/paid',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': orderHmac,
        },
        payload: orderRaw,
      });

      expect(orderResp.statusCode).toBe(200);
      const orderJson = orderResp.json();
      expect(orderJson.action).toBe('INVOICE_ISSUED');
      expect(orderJson.invoice.invoiceNumber).toBe('RE-2026-000001');
      expect(orderJson.invoice.taxRegime).toBe('REVERSE_CHARGE');
      expect(orderJson.invoice.taxTotalCents).toBe(0);
      expect(orderJson.invoice.grossTotalCents).toBe(52000);

      // Duplicate webhook delivery must be idempotent (zero new sequence numbers!)
      const dupResp = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/paid',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': orderHmac,
        },
        payload: orderRaw,
      });
      expect(dupResp.statusCode).toBe(200);
      expect(dupResp.json().action).toBe('IDEMPOTENT_EXISTING_INVOICE');

      // 2. Partial Refund webhook with real HMAC -> Auto Credit Note (TypeCode 381)!
      const refundPayload: ShopifyRefundPayload = {
        id: 88001,
        order_id: 77001,
        created_at: '2026-12-26T14:30:00Z',
        note: 'Partial seat cancellation',
        refund_line_items: [
          {
            id: 301,
            line_item_id: 11,
            quantity: 1,
            subtotal: '250.00',
            total_tax: '0.00',
            line_item: frOrder.line_items[0],
          },
        ],
      };

      const refundRaw = JSON.stringify(refundPayload);
      const refundHmac = computeShopifyWebhookHmac(refundRaw, config.shopifyApiSecret);
      const refundResp = await app.inject({
        method: 'POST',
        url: '/webhooks/refunds/create',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': refundHmac,
        },
        payload: refundRaw,
      });

      expect(refundResp.statusCode).toBe(200);
      const refundJson = refundResp.json();
      expect(refundJson.action).toBe('CREDIT_NOTE_381_ISSUED');
      expect(refundJson.invoice.typeCode).toBe('381');
      expect(refundJson.invoice.invoiceNumber).toBe('GS-2026-000001');
      expect(refundJson.invoice.grossTotalCents).toBe(25000);
      expect(refundJson.invoice.xrechnungXml).toContain('<ram:TypeCode>381</ram:TypeCode>');
      expect(refundJson.invoice.xrechnungXml).toContain('<ram:IssuerAssignedID>RE-2026-000001</ram:IssuerAssignedID>');
      expect(validateCiiXml(refundJson.invoice.xrechnungXml).valid).toBe(true);

      // 3. Download ZUGFeRD PDF/A-3 over HTTP and verify byte-for-byte factur-x.xml extraction!
      const pdfResp = await app.inject({
        method: 'GET',
        url: `/api/invoices/${orderJson.invoice.id}/zugferd.pdf?lang=fr`,
      });
      expect(pdfResp.statusCode).toBe(200);
      expect(pdfResp.headers['content-type']).toBe('application/pdf');
      const extracted = await extractFacturXXml(new Uint8Array(pdfResp.rawPayload));
      expect(extracted.afRelationship).toBe('Alternative');
      expect(extracted.xmlString).toBe(orderJson.invoice.facturxXml);

      // 4. Download XRechnung XML & DATEV EXTF CSV
      const xmlResp = await app.inject({
        method: 'GET',
        url: `/api/invoices/${orderJson.invoice.id}/xrechnung.xml`,
      });
      expect(xmlResp.statusCode).toBe(200);
      expect(validateCiiXml(xmlResp.body).valid).toBe(true);

      const datevResp = await app.inject({
        method: 'GET',
        url: `/api/export/datev?shop=${encodeURIComponent(shopDomain)}&from=2026-01-01&to=2026-12-31&chart=SKR03`,
      });
      expect(datevResp.statusCode).toBe(200);
      expect(datevResp.body).toContain('"EXTF";700;21;"Buchungsstapel"');
      expect(datevResp.body).toContain('"RE-2026-000001"');
      expect(datevResp.body).toContain('"GS-2026-000001"');
      expect(datevResp.body).toContain('"FR40303265045"');

      // 5. Admin Polaris Dashboard HTML check
      const uiResp = await app.inject({ method: 'GET', url: '/' });
      expect(uiResp.statusCode).toBe(200);
      expect(uiResp.body).toContain('EUFlow E-Invoice');
      expect(uiResp.body).toContain('ZUGFeRD 2.3');
    } finally {
      await app.close();
      ledger.close();
    }
  });

  it('never counts cancelled/draft/test orders toward plan quota, gates DATEV to Growth Flat, and builds valid Shopify GraphQL Billing mutation', async () => {
    const mockBillingFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          appSubscriptionCreate: {
            userErrors: [],
            confirmationUrl: 'https://live-shop.myshopify.com/admin/charges/confirm/999',
            appSubscription: {
              id: 'gid://shopify/AppSubscription/999',
              name: 'EUFlow Growth Flat',
              status: 'PENDING',
              test: false,
              trialDays: 7,
            },
          },
        },
      }),
    })) as unknown as typeof fetch;

    const { app, ledger, config } = createTestServer({ billingFetchFn: mockBillingFetch });
    const shopDomain = 'live-shop.myshopify.com';

    try {
      const shop = ledger.ensureShop(shopDomain);
      ledger.upsertShop({
        ...shop,
        plan: 'free',
        isDevStore: false,
        accessToken: 'euflow_test_oauth_token_live',
      });

      // Cancelled order via webhook -> ZERO quota, ZERO invoice sequence
      const cancelledOrder: ShopifyOrderPayload = {
        id: 55001,
        name: '#CANC-1',
        created_at: '2026-12-26T10:00:00Z',
        cancelled_at: '2026-12-26T10:05:00Z',
        cancel_reason: 'customer',
        financial_status: 'voided',
        currency: 'EUR',
        total_price: '99.00',
        email: 'cancel@demo-buyer.invalid',
        line_items: [{ id: 1, title: 'Cancelled Item', quantity: 1, price: '99.00' }],
      };
      const rawCancel = JSON.stringify(cancelledOrder);
      const cancelResp = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/create',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': computeShopifyWebhookHmac(rawCancel, config.shopifyApiSecret),
        },
        payload: rawCancel,
      });
      expect(cancelResp.statusCode).toBe(200);
      expect(cancelResp.json().action).toBe('SKIPPED_NON_BILLABLE_ZERO_QUOTA');

      const usage = ledger.getMonthlyUsage(shopDomain, '2026-12');
      expect(usage.billableDocsCount).toBe(0);
      expect(usage.nonBillableSkippedCount).toBe(1);

      // Free plan cannot export DATEV EXTF -> 403
      const blockedDatev = await app.inject({
        method: 'GET',
        url: `/api/export/datev?shop=${encodeURIComponent(shopDomain)}`,
      });
      expect(blockedDatev.statusCode).toBe(403);

      // Upgrade via Shopify Admin GraphQL Billing API -> Growth Flat ($29/mo)
      const subResp = await app.inject({
        method: 'POST',
        url: '/api/billing/subscribe',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ shop: shopDomain, plan: 'growth' }),
      });
      expect(subResp.statusCode).toBe(200);
      const subJson = subResp.json();
      expect(subJson.mode).toBe('SHOPIFY_GRAPHQL');
      expect(subJson.graphqlPayload.query).toContain('appSubscriptionCreate');
      expect(subJson.graphqlPayload.variables.lineItems[0].plan.appRecurringPricingDetails.price.amount).toBe(29);
      expect(mockBillingFetch).toHaveBeenCalledTimes(1);

      // Callback activates Growth Flat -> DATEV EXTF now succeeds!
      const cbResp = await app.inject({
        method: 'GET',
        url: `/api/billing/callback?shop=${encodeURIComponent(shopDomain)}&plan=growth&charge_id=gid://shopify/AppSubscription/999`,
      });
      expect(cbResp.statusCode).toBe(200);
      expect(cbResp.json().activePlan).toBe('growth');

      const unlockedDatev = await app.inject({
        method: 'GET',
        url: `/api/export/datev?shop=${encodeURIComponent(shopDomain)}`,
      });
      expect(unlockedDatev.statusCode).toBe(200);
    } finally {
      await app.close();
      ledger.close();
    }
  });

  it('handles all mandatory Shopify GDPR compliance webhooks & app/uninstalled with real HMAC', async () => {
    const { app, ledger, config } = createTestServer();
    const shopDomain = config.defaultShopDomain;

    try {
      // Seed a skipped order with customer email so we can verify redaction
      ledger.recordNonBillableOrder({
        shopDomain,
        shopifyOrderId: 'draft-pii-1',
        status: 'draft',
        reason: 'Draft test',
        customerEmail: 'erika.mustermann@demo-buyer.invalid',
      });

      const sendSigned = async (url: string, topic: string, bodyObj: Record<string, unknown>) => {
        const raw = JSON.stringify(bodyObj);
        return app.inject({
          method: 'POST',
          url,
          headers: {
            'content-type': 'application/json',
            'x-shopify-topic': topic,
            'x-shopify-shop-domain': shopDomain,
            'x-shopify-hmac-sha256': computeShopifyWebhookHmac(raw, config.shopifyApiSecret),
          },
          payload: raw,
        });
      };

      // 1. customers/data_request
      const rData = await sendSigned('/webhooks/compliance', 'customers/data_request', {
        shop_domain: shopDomain,
        customer: { id: 101, email: 'erika.mustermann@demo-buyer.invalid' },
        orders_requested: [77001],
      });
      expect(rData.statusCode).toBe(200);
      expect(rData.json().action).toBe('GDPR_DATA_REQUEST_FULFILLED');

      // 2. customers/redact
      const rCust = await sendSigned('/webhooks/compliance', 'customers/redact', {
        shop_domain: shopDomain,
        customer: { id: 101, email: 'erika.mustermann@demo-buyer.invalid' },
        orders_to_redact: [77001],
      });
      expect(rCust.statusCode).toBe(200);
      expect(rCust.json().action).toBe('GDPR_CUSTOMER_REDACTED');
      expect(rCust.json().details.nonBillableRedacted).toBe(1);

      // 3. app/uninstalled
      const rUninst = await sendSigned('/webhooks/app/uninstalled', 'app/uninstalled', {
        shop_domain: shopDomain,
      });
      expect(rUninst.statusCode).toBe(200);
      expect(rUninst.json().action).toBe('SHOP_UNINSTALLED');

      // 4. shop/redact
      const rShop = await sendSigned('/webhooks/compliance', 'shop/redact', {
        shop_domain: shopDomain,
      });
      expect(rShop.statusCode).toBe(200);
      expect(rShop.json().action).toBe('GDPR_SHOP_REDACTED');
      expect(rShop.json().details.credentialsPurged).toBe(true);
      expect(ledger.getShop(shopDomain)?.accessToken).toBeUndefined();
      expect(ledger.listNonBillableOrders(shopDomain)).toHaveLength(0);
    } finally {
      await app.close();
      ledger.close();
    }
  });

  it('enforces exact 25-doc Free quota boundary (ignoring 10 cancelled/test orders) and serves live HTTP TCP endpoints', async () => {
    const { app, ledger, config } = createTestServer();
    const shopDomain = 'quota-live.myshopify.com';

    try {
      const shop = ledger.ensureShop(shopDomain);
      ledger.upsertShop({ ...shop, plan: 'free', isDevStore: false });

      // Send 10 cancelled/test orders -> MUST NOT count toward the 25-doc Free quota!
      for (let i = 1; i <= 10; i++) {
        const raw = JSON.stringify({
          id: 99000 + i,
          name: `#TEST-${i}`,
          created_at: '2026-12-26T09:00:00Z',
          test: i % 2 === 0,
          cancelled_at: i % 2 === 1 ? '2026-12-26T09:05:00Z' : null,
          currency: 'EUR',
          total_price: '50.00',
          line_items: [{ id: 1, title: 'Skipped', quantity: 1, price: '50.00' }],
        });
        const r = await app.inject({
          method: 'POST',
          url: '/webhooks/orders/create',
          headers: {
            'content-type': 'application/json',
            'x-shopify-shop-domain': shopDomain,
            'x-shopify-hmac-sha256': computeShopifyWebhookHmac(raw, config.shopifyApiSecret),
          },
          payload: raw,
        });
        expect(r.statusCode).toBe(200);
        expect(r.json().action).toBe('SKIPPED_NON_BILLABLE_ZERO_QUOTA');
      }

      // Issue exactly 25 valid paid orders -> all 25 succeed!
      for (let i = 1; i <= 25; i++) {
        const raw = JSON.stringify({
          id: 10000 + i,
          name: `#VALID-${i}`,
          created_at: '2026-12-26T10:00:00Z',
          processed_at: '2026-12-26T10:00:00Z',
          financial_status: 'paid',
          currency: 'EUR',
          total_price: '119.00',
          email: `buyer${i}@firma.de`,
          billing_address: {
            company: `Kunde ${i} GmbH`,
            address1: 'Hauptstr. 1',
            city: 'Berlin',
            zip: '10115',
            country_code: 'DE',
          },
          line_items: [{ id: i, title: 'Hardware Module', quantity: 1, price: '100.00' }],
        });
        const r = await app.inject({
          method: 'POST',
          url: '/webhooks/orders/paid',
          headers: {
            'content-type': 'application/json',
            'x-shopify-shop-domain': shopDomain,
            'x-shopify-hmac-sha256': computeShopifyWebhookHmac(raw, config.shopifyApiSecret),
          },
          payload: raw,
        });
        expect(r.statusCode).toBe(200);
        expect(r.json().action).toBe('INVOICE_ISSUED');
      }

      // 26th valid order hits Free limit via Shopify Webhook -> MUST return HTTP 200 with ok:false
      // so Shopify does NOT treat it as delivery failure and auto-delete the app's webhook subscription!
      const raw26 = JSON.stringify({
        id: 10026,
        name: '#VALID-26',
        created_at: '2026-12-26T11:00:00Z',
        processed_at: '2026-12-26T11:00:00Z',
        financial_status: 'paid',
        currency: 'EUR',
        total_price: '119.00',
        email: 'buyer26@firma.de',
        billing_address: {
          company: 'Kunde 26 GmbH',
          address1: 'Hauptstr. 26',
          city: 'Berlin',
          zip: '10115',
          country_code: 'DE',
        },
        line_items: [{ id: 26, title: 'Hardware Module', quantity: 1, price: '100.00' }],
      });
      const r26 = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/paid',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': computeShopifyWebhookHmac(raw26, config.shopifyApiSecret),
        },
        payload: raw26,
      });
      expect(r26.statusCode).toBe(200);
      expect(r26.json().ok).toBe(false);
      expect(r26.json().action).toBe('QUOTA_EXCEEDED');
      expect(r26.json().details.usedBillableDocs).toBe(25);
      expect(r26.json().details.skippedNonBillableDocs).toBe(10);

      // Direct merchant API (/api/invoices/test) still returns HTTP 402 when quota is exceeded
      const apiQuotaBlocked = await app.inject({
        method: 'POST',
        url: `/api/invoices/test?shop=${encodeURIComponent(shopDomain)}`,
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ buyerName: 'Blocked Co', unitPriceEur: 100 }),
      });
      expect(apiQuotaBlocked.statusCode).toBe(402);

      // Live TCP socket smoke test on ephemeral port
      const address = await app.listen({ port: 0, host: '127.0.0.1' });
      const healthRes = await fetch(`${address}/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { status: string };
      expect(healthJson.status).toBe('ok');

      const auditRes = await fetch(
        `${address}/api/audit/verify?shop=${encodeURIComponent(shopDomain)}`,
      );
      expect(auditRes.status).toBe(200);
      const auditJson = (await auditRes.json()) as { valid: boolean; totalRecords: number };
      expect(auditJson.valid).toBe(true);
      expect(auditJson.totalRecords).toBe(25);
    } finally {
      await app.close();
      ledger.close();
    }
  });

  it('prevents Stored XSS in Polaris UI, blocks billing bypass via PUT /api/shop, and sanitizes prefixes & Content-Disposition headers', async () => {
    const { app, ledger, config } = createTestServer();
    const shopDomain = 'sec-hardening.myshopify.com';

    try {
      const shop = ledger.ensureShop(shopDomain);
      ledger.upsertShop({
        ...shop,
        plan: 'free',
        isDevStore: false,
        accessToken: 'euflow_test_original_oauth_token',
        billingSubscriptionId: 'gid://shopify/AppSubscription/orig',
      });

      // 1. Attempt privilege escalation / billing bypass + header-injection prefix via PUT /api/shop
      const tamperResp = await app.inject({
        method: 'PUT',
        url: `/api/shop?shop=${encodeURIComponent(shopDomain)}`,
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({
          plan: 'growth',
          isDevStore: true,
          accessToken: 'hijacked_token',
          billingSubscriptionId: 'gid://shopify/AppSubscription/spoofed',
          billingStatus: 'ACTIVE',
          invoicePrefix: 'RE"\r\nX-Injected: evil',
          creditNotePrefix: 'GS/..\\;bad',
        }),
      });
      expect(tamperResp.statusCode).toBe(200);

      const persisted = ledger.getShop(shopDomain)!;
      expect(persisted.plan).toBe('free');
      expect(persisted.isDevStore).toBe(false);
      expect(persisted.accessToken).toBe('euflow_test_original_oauth_token');
      expect(persisted.billingSubscriptionId).toBe('gid://shopify/AppSubscription/orig');
      expect(persisted.invoicePrefix).toMatch(/^[A-Za-z0-9_-]{1,16}$/);
      expect(persisted.creditNotePrefix).toMatch(/^[A-Za-z0-9_-]{1,16}$/);

      // DATEV export must still be blocked on Free plan (self-upgrade failed!)
      const datevStillBlocked = await app.inject({
        method: 'GET',
        url: `/api/export/datev?shop=${encodeURIComponent(shopDomain)}`,
      });
      expect(datevStillBlocked.statusCode).toBe(403);

      // 2. Storefront buyer with malicious XSS payload in company name -> issue invoice via signed webhook
      const xssPayload = '<img src=x onerror="alert(1)"> & \'Evil\' GmbH';
      const xssOrderRaw = JSON.stringify({
        id: 66001,
        name: '#XSS-1',
        created_at: '2026-12-26T12:00:00Z',
        processed_at: '2026-12-26T12:00:00Z',
        financial_status: 'paid',
        currency: 'EUR',
        total_price: '119.00',
        email: 'attacker@evil-demo.invalid',
        billing_address: {
          company: xssPayload,
          address1: 'Main 1',
          city: 'Berlin',
          zip: '10115',
          country_code: 'DE',
        },
        line_items: [{ id: 1, title: 'Sensor', quantity: 1, price: '100.00' }],
      });
      const xssWebhookResp = await app.inject({
        method: 'POST',
        url: '/webhooks/orders/paid',
        headers: {
          'content-type': 'application/json',
          'x-shopify-shop-domain': shopDomain,
          'x-shopify-hmac-sha256': computeShopifyWebhookHmac(xssOrderRaw, config.shopifyApiSecret),
        },
        payload: xssOrderRaw,
      });
      expect(xssWebhookResp.statusCode).toBe(200);
      const issuedId = xssWebhookResp.json().invoice.id as string;

      // 3. Verify Content-Disposition filename headers are strictly sanitized (no quotes/CRLF/slashes)
      const xmlDl = await app.inject({
        method: 'GET',
        url: `/api/invoices/${issuedId}/xrechnung.xml`,
      });
      expect(xmlDl.statusCode).toBe(200);
      const xmlCd = String(xmlDl.headers['content-disposition']);
      expect(xmlCd).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
      // Also ensure XML itself properly escaped <img ...>
      expect(xmlDl.body).not.toContain('<img src=x');
      expect(xmlDl.body).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');

      const pdfDl = await app.inject({
        method: 'GET',
        url: `/api/invoices/${issuedId}/zugferd.pdf?lang=de`,
      });
      expect(pdfDl.statusCode).toBe(200);
      expect(String(pdfDl.headers['content-disposition'])).toMatch(
        /^attachment; filename="[A-Za-z0-9._-]+"$/,
      );

      // 4. Verify Polaris Admin Dashboard HTML renders dynamic data via safe DOM nodes (zero HTML sinks & zero inline onclick)
      const uiResp = await app.inject({ method: 'GET', url: '/' });
      expect(uiResp.statusCode).toBe(200);
      const html = uiResp.body;
      expect(html).toContain('function escapeHtml(value)');
      expect(html).toContain('const safeIdUrl = encodeURIComponent(');
      expect(html).toContain('data-credit-note-id');
      expect(html).not.toMatch(new RegExp('\\.' + ['inner', 'HTML'].join('') + '\\s*=', 'i'));
      expect(html).not.toContain("onclick=\"issueCreditNote('");
      expect(html).not.toContain("'<td>' + inv.buyerName");
      expect(html).toContain("showBannerText('error', 'Error: ' + (data.error");

      // Execute the exact escapeHtml function extracted from dashboard script to prove XSS payload is neutralized
      const escapeFnMatch = /function escapeHtml\(value\) \{[\s\S]*?\n    \}/.exec(html);
      expect(escapeFnMatch).not.toBeNull();
      const escapeHtmlFn = new Function(`${escapeFnMatch![0]}; return escapeHtml;`)() as (
        v: string,
      ) => string;
      const escaped = escapeHtmlFn(xssPayload);
      expect(escaped).toBe(
        '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Evil&#39; GmbH',
      );
      expect(escaped).not.toContain('<img');
    } finally {
      await app.close();
      ledger.close();
    }
  });
});
