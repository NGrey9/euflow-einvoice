import type {
  ShopifyOrderPayload,
  ShopifyRefundPayload,
} from '../types/invoice.js';
import type { GoBDLedger, LedgerInvoiceRecord } from '../compliance/ledger.js';
import type { EuViesValidator } from '../compliance/vies.js';
import {
  extractShopifyB2BMetadata,
  isNonBillableShopifyOrder,
  mapShopifyOrderToInvoice,
  mapShopifyRefundToCreditNote,
} from '../einvoice/shopify-mapper.js';
import { checkPlanQuota } from './billing.js';

export interface WebhookOutcome {
  ok: boolean;
  topic: string;
  action: string;
  invoice?: LedgerInvoiceRecord;
  details?: Record<string, unknown>;
}

export class ShopifyWebhookProcessor {
  constructor(
    private readonly ledger: GoBDLedger,
    private readonly vies: EuViesValidator,
  ) {}

  async handleWebhook(
    topic: string,
    shopDomain: string,
    payload: unknown,
  ): Promise<WebhookOutcome> {
    const normalizedTopic = topic.trim().toLowerCase();

    switch (normalizedTopic) {
      case 'orders/create':
        return this.handleOrderWebhook('orders/create', shopDomain, payload as ShopifyOrderPayload);
      case 'orders/paid':
        return this.handleOrderWebhook('orders/paid', shopDomain, payload as ShopifyOrderPayload);
      case 'refunds/create':
        return this.handleRefundCreate(shopDomain, payload as ShopifyRefundPayload);
      case 'app/uninstalled':
        this.ledger.markShopUninstalled(shopDomain);
        return {
          ok: true,
          topic: normalizedTopic,
          action: 'SHOP_UNINSTALLED',
          details: { shopDomain },
        };
      case 'customers/data_request': {
        const body = (payload ?? {}) as {
          customer?: { id?: string | number; email?: string };
          orders_requested?: Array<string | number>;
        };
        const result = this.ledger.handleCustomerDataRequest({
          shopDomain,
          customerId: body.customer?.id ? String(body.customer.id) : undefined,
          customerEmail: body.customer?.email,
          ordersRequested: body.orders_requested,
        });
        return {
          ok: true,
          topic: normalizedTopic,
          action: 'GDPR_DATA_REQUEST_FULFILLED',
          details: result,
        };
      }
      case 'customers/redact': {
        const body = (payload ?? {}) as {
          customer?: { id?: string | number; email?: string };
          orders_to_redact?: Array<string | number>;
        };
        const result = this.ledger.handleCustomerRedact({
          shopDomain,
          customerId: body.customer?.id ? String(body.customer.id) : undefined,
          customerEmail: body.customer?.email,
          ordersToRedact: body.orders_to_redact,
        });
        return {
          ok: true,
          topic: normalizedTopic,
          action: 'GDPR_CUSTOMER_REDACTED',
          details: result,
        };
      }
      case 'shop/redact': {
        const result = this.ledger.handleShopRedact(shopDomain);
        return {
          ok: true,
          topic: normalizedTopic,
          action: 'GDPR_SHOP_REDACTED',
          details: result,
        };
      }
      default:
        return {
          ok: true,
          topic: normalizedTopic,
          action: 'IGNORED_TOPIC',
          details: { message: `Unhandled webhook topic "${normalizedTopic}" acknowledged` },
        };
    }
  }

  private async handleOrderWebhook(
    topic: 'orders/create' | 'orders/paid',
    shopDomain: string,
    order: ShopifyOrderPayload,
  ): Promise<WebhookOutcome> {
    const shop = this.ledger.ensureShop(shopDomain);
    const orderId = String(order.id);

    // 1. Cancelled / Test / Draft / Voided orders NEVER consume a GoBD sequence number and NEVER count toward quota!
    const nonBillable = isNonBillableShopifyOrder(order);
    if (nonBillable.nonBillable) {
      const skipped = this.ledger.recordNonBillableOrder({
        shopDomain,
        shopifyOrderId: orderId,
        shopifyOrderName: order.name,
        status: order.cancelled_at
          ? 'cancelled'
          : order.test
            ? 'test'
            : (order.financial_status ?? 'draft'),
        reason: nonBillable.reason ?? 'Non-billable order',
        customerEmail: order.contact_email ?? order.email ?? order.customer?.email,
        issueDate: order.created_at,
      });
      return {
        ok: true,
        topic,
        action: 'SKIPPED_NON_BILLABLE_ZERO_QUOTA',
        details: {
          orderId,
          reason: skipped.reason,
          countsTowardQuota: false,
        },
      };
    }

    // 2. On orders/create, only issue immediately if paid or shop enabled issueOnOrderCreate
    const finStatus = (order.financial_status ?? '').toLowerCase();
    if (topic === 'orders/create' && finStatus !== 'paid' && !shop.issueOnOrderCreate) {
      this.ledger.appendAuditEvent(shopDomain, 'ORDER_PENDING_PAYMENT', orderId, {
        orderName: order.name,
        financialStatus: finStatus || 'pending',
      });
      return {
        ok: true,
        topic,
        action: 'DEFERRED_UNTIL_PAID',
        details: { orderId, financialStatus: finStatus || 'pending' },
      };
    }

    // 3. Check idempotency before quota check
    const existing = this.ledger.getInvoiceByShopifyOrderId(shopDomain, orderId);
    if (existing) {
      return {
        ok: true,
        topic,
        action: 'IDEMPOTENT_EXISTING_INVOICE',
        invoice: existing,
      };
    }

    // 4. Plan quota check (excludes cancelled/draft orders!)
    const orderMonth = (order.processed_at ?? order.created_at).slice(0, 7);
    const usage = this.ledger.getMonthlyUsage(shopDomain, orderMonth);
    const quota = checkPlanQuota(shop, usage);
    if (!quota.allowed) {
      this.ledger.appendAuditEvent(shopDomain, 'QUOTA_EXCEEDED', orderId, {
        plan: shop.plan,
        used: quota.usedBillableDocs,
        reason: quota.reason,
      });
      return {
        ok: false,
        topic,
        action: 'QUOTA_EXCEEDED',
        details: {
          reason: quota.reason,
          usedBillableDocs: quota.usedBillableDocs,
          skippedNonBillableDocs: quota.skippedNonBillableDocs,
        },
      };
    }

    // 5. VIES VAT Validation (async BEFORE entering SQLite BEGIN IMMEDIATE lock!)
    const b2bMeta = extractShopifyB2BMetadata(order);
    const viesResult = b2bMeta.buyerVatId
      ? await this.vies.verifyVatId(b2bMeta.buyerVatId)
      : undefined;

    // 6. Atomic GoBD Sequential Issuance + EN 16931 Validation
    const { record, created } = this.ledger.issueDocumentAtomic({
      shopDomain,
      docType: 'INVOICE',
      shopifyOrderId: orderId,
      shopifyOrderName: order.name,
      countsTowardQuota: true,
      buildDocument: (allocatedNumber) =>
        mapShopifyOrderToInvoice({
          order:
            topic === 'orders/paid'
              ? { ...order, financial_status: order.financial_status || 'paid' }
              : order,
          shop,
          invoiceNumber: allocatedNumber,
          viesResult,
        }),
    });

    return {
      ok: true,
      topic,
      action: created ? 'INVOICE_ISSUED' : 'IDEMPOTENT_EXISTING_INVOICE',
      invoice: record,
      details: {
        invoiceNumber: record.invoiceNumber,
        taxRegime: record.taxRegime,
        viesStatus: viesResult?.status ?? 'NOT_APPLICABLE',
      },
    };
  }

  private async handleRefundCreate(
    shopDomain: string,
    refund: ShopifyRefundPayload,
  ): Promise<WebhookOutcome> {
    const orderId = String(refund.order_id);
    const refundId = String(refund.id);
    const original = this.ledger.getInvoiceByShopifyOrderId(shopDomain, orderId);

    if (!original) {
      this.ledger.appendAuditEvent(shopDomain, 'REFUND_WITHOUT_INVOICE', refundId, {
        orderId,
        note: 'No finalized invoice found for refunded order (e.g. cancelled before invoice issuance).',
      });
      return {
        ok: true,
        topic: 'refunds/create',
        action: 'NO_ORIGINAL_INVOICE_SKIPPED',
        details: { orderId, refundId },
      };
    }

    // Auto-issue EN 16931 Credit Note (TypeCode 381) referencing original invoice (BT-25/BT-26)
    const { record, created } = this.ledger.issueDocumentAtomic({
      shopDomain,
      docType: 'CREDIT_NOTE',
      shopifyOrderId: orderId,
      shopifyOrderName: original.shopifyOrderName ?? undefined,
      shopifyRefundId: refundId,
      countsTowardQuota: true,
      buildDocument: (allocatedNumber) =>
        mapShopifyRefundToCreditNote({
          refund,
          originalInvoice: original.document,
          creditNoteNumber: allocatedNumber,
        }),
    });

    return {
      ok: true,
      topic: 'refunds/create',
      action: created ? 'CREDIT_NOTE_381_ISSUED' : 'IDEMPOTENT_EXISTING_CREDIT_NOTE',
      invoice: record,
      details: {
        creditNoteNumber: record.invoiceNumber,
        precedingInvoiceNumber: original.invoiceNumber,
        typeCode: record.typeCode,
      },
    };
  }
}
