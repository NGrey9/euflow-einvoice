import type {
  AllowanceCharge,
  BuyerParty,
  InvoiceDocument,
  InvoiceLanguage,
  InvoiceLine,
  ShopSettings,
  ShopifyOrderPayload,
  ShopifyRefundPayload,
  VatCategoryCode,
} from '../types/invoice.js';
import {
  calculateInvoiceTotals,
  computeLineTotalCents,
  roundHalfUp,
  toCents,
} from './money.js';
import {
  determineEuTaxTreatment,
  type ViesVerificationResult,
} from '../compliance/vies.js';

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function extractDateOnly(isoTimestamp: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(isoTimestamp);
  return match ? match[1]! : new Date().toISOString().slice(0, 10);
}

/**
 * Extract B2B metadata (EU VAT ID & German Leitweg-ID) from Shopify Order note_attributes or order note.
 */
export function extractShopifyB2BMetadata(order: ShopifyOrderPayload): {
  buyerVatId?: string;
  leitwegId?: string;
  supplyType?: 'SERVICES' | 'GOODS';
} {
  let buyerVatId: string | undefined;
  let leitwegId: string | undefined;
  let supplyType: 'SERVICES' | 'GOODS' | undefined;

  for (const attr of order.note_attributes ?? []) {
    const key = attr.name.trim().toLowerCase();
    const val = attr.value.trim();
    if (!val) continue;
    if (
      key === 'vat_id' ||
      key === 'eu_vat_id' ||
      key === 'ust_id' ||
      key === 'ust-idnr' ||
      key === 'tax_id' ||
      key === 'buyer_vat_id'
    ) {
      buyerVatId = val.replace(/\s+/g, '').toUpperCase();
    } else if (
      key === 'leitweg_id' ||
      key === 'leitweg-id' ||
      key === 'buyer_reference'
    ) {
      leitwegId = val;
    } else if (key === 'supply_type') {
      if (val.toUpperCase() === 'SERVICES' || val.toUpperCase() === 'GOODS') {
        supplyType = val.toUpperCase() as 'SERVICES' | 'GOODS';
      }
    }
  }

  // Fallback: inspect order note / customer note for explicit VAT or Leitweg patterns
  const combinedNote = `${order.note ?? ''}\n${order.customer?.note ?? ''}`;
  if (!buyerVatId) {
    const vatMatch = /(?:VAT|USt-?IdNr\.?|TVA)\s*[:#]?\s*([A-Z]{2}[A-Z0-9]{8,12})/i.exec(
      combinedNote,
    );
    if (vatMatch?.[1]) buyerVatId = vatMatch[1].toUpperCase();
  }
  if (!leitwegId) {
    const lwMatch = /Leitweg-?ID\s*[:#]?\s*(\d{2,12}(?:-[A-Za-z0-9]{1,30})?-\d{2})/i.exec(
      combinedNote,
    );
    if (lwMatch?.[1]) leitwegId = lwMatch[1];
  }

  return { buyerVatId, leitwegId, supplyType };
}

function chooseLanguage(buyerCountry: string, defaultLang: InvoiceLanguage): InvoiceLanguage {
  const c = buyerCountry.toUpperCase();
  if (c === 'DE' || c === 'AT') return 'de';
  if (c === 'FR' || c === 'MC') return 'fr';
  return defaultLang;
}

/**
 * Checks whether a Shopify order is cancelled, voided, or a draft/test order that MUST NOT count toward quota.
 */
export function isNonBillableShopifyOrder(order: ShopifyOrderPayload): {
  nonBillable: boolean;
  reason?: string;
} {
  if (order.cancelled_at) {
    return { nonBillable: true, reason: `Order cancelled (${order.cancel_reason ?? 'cancelled'})` };
  }
  if (order.test === true) {
    return { nonBillable: true, reason: 'Shopify test order (never counted toward quota)' };
  }
  const fin = (order.financial_status ?? '').toLowerCase();
  if (fin === 'voided' || fin === 'draft') {
    return { nonBillable: true, reason: `Non-billable financial status: ${fin}` };
  }
  return { nonBillable: false };
}

/**
 * Converts a Shopify Order payload into a canonical EN 16931 InvoiceDocument (TypeCode 380),
 * applying EU VIES Reverse Charge / Intra-Community / Export / Domestic VAT logic with exact integer-cent math.
 */
export function mapShopifyOrderToInvoice(params: {
  order: ShopifyOrderPayload;
  shop: ShopSettings;
  invoiceNumber: string;
  viesResult?: ViesVerificationResult;
}): InvoiceDocument {
  const { order, shop, invoiceNumber, viesResult } = params;
  const b2bMeta = extractShopifyB2BMetadata(order);
  const addr = order.billing_address ?? order.shipping_address;
  const buyerCountry = (addr?.country_code ?? shop.seller.address.countryCode).toUpperCase();
  const buyerEmail =
    order.contact_email ?? order.email ?? order.customer?.email ?? 'billing@customer.eu';
  const buyerName =
    addr?.company?.trim() ||
    addr?.name?.trim() ||
    [addr?.first_name, addr?.last_name].filter(Boolean).join(' ').trim() ||
    [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(' ').trim() ||
    'Customer';

  const language = chooseLanguage(buyerCountry, shop.defaultLanguage);
  const issueDate = extractDateOnly(order.processed_at ?? order.created_at);
  const dueDate = addDaysIso(issueDate, shop.defaultPaymentTermsDays);

  const taxDecision = determineEuTaxTreatment({
    sellerCountryCode: shop.seller.address.countryCode,
    buyerCountryCode: buyerCountry,
    buyerVatId: b2bMeta.buyerVatId,
    viesResult,
    supplyType: b2bMeta.supplyType ?? 'SERVICES',
    isSmallBusinessExempt: shop.isSmallBusinessExempt,
    language,
  });

  const buyer: BuyerParty = {
    buyerId: order.customer?.id ? String(order.customer.id) : undefined,
    name: buyerName,
    vatId: b2bMeta.buyerVatId,
    address: {
      line1: addr?.address1?.trim() || 'Address on file',
      line2: addr?.address2?.trim() || undefined,
      city: addr?.city?.trim() || 'Berlin',
      postalCode: addr?.zip?.trim() || '10115',
      subdivision: addr?.province_code || addr?.province || undefined,
      countryCode: buyerCountry,
    },
    electronicAddress: {
      schemeId: 'EM',
      value: buyerEmail,
    },
  };

  const taxesIncluded = Boolean(order.taxes_included);

  // Convert Shopify line items into exact EN 16931 net lines
  const lines: InvoiceLine[] = order.line_items.map((item, idx) => {
    const qty = item.quantity > 0 ? item.quantity : 1;
    let vatCategory: VatCategoryCode = taxDecision.vatCategoryCode;
    let vatRate = taxDecision.vatRatePercent;

    // For standard domestic orders, respect per-line Shopify tax rate (e.g. German 7% reduced VAT for books/food vs 19%)
    if (
      taxDecision.taxRegime === 'DOMESTIC' &&
      item.tax_lines &&
      item.tax_lines.length > 0 &&
      item.tax_lines[0]!.rate > 0
    ) {
      vatRate = Number((item.tax_lines[0]!.rate * 100).toFixed(2));
      vatCategory = 'S';
    } else if (taxDecision.taxRegime === 'DOMESTIC' && item.taxable === false) {
      vatCategory = 'E';
      vatRate = 0;
    }

    const rawUnitPriceCents = toCents(item.price);
    const allocDiscountCents = (item.discount_allocations ?? []).reduce(
      (sum, da) => sum + toCents(da.amount),
      0,
    );
    const rawLineDiscountCents = Math.max(
      toCents(item.total_discount ?? '0'),
      allocDiscountCents,
    );

    let netLineCents: number;
    let netUnitPrice: number;
    let lineAllowances: AllowanceCharge[] | undefined;

    if (taxesIncluded && vatRate > 0) {
      const divisor = 1 + vatRate / 100;
      const netGrossBeforeDiscCents = roundHalfUp((rawUnitPriceCents * qty) / divisor);
      const netDiscountCents = roundHalfUp(rawLineDiscountCents / divisor);
      netLineCents = netGrossBeforeDiscCents - netDiscountCents;
      // 4-decimal net unit price so round2(netUnitPrice * qty - netDiscount) == netLineCents
      const exactUnit = netGrossBeforeDiscCents / 100 / qty;
      netUnitPrice = Number(exactUnit.toFixed(4));
      if (netDiscountCents > 0) {
        lineAllowances = [
          {
            isCharge: false,
            amountCents: netDiscountCents,
            reasonCode: '95',
            reason: 'Line discount',
          },
        ];
      }
      // Guarantee exact 0-cent line reconciliation
      netLineCents = computeLineTotalCents({
        quantity: qty,
        netUnitPrice,
        allowancesCharges: lineAllowances,
      });
    } else {
      netUnitPrice = Number((rawUnitPriceCents / 100).toFixed(4));
      if (rawLineDiscountCents > 0) {
        lineAllowances = [
          {
            isCharge: false,
            amountCents: rawLineDiscountCents,
            reasonCode: '95',
            reason: 'Line discount',
          },
        ];
      }
      netLineCents = computeLineTotalCents({
        quantity: qty,
        netUnitPrice,
        allowancesCharges: lineAllowances,
      });
    }

    const fullTitle = item.variant_title
      ? `${item.title} (${item.variant_title})`
      : item.title;

    return {
      id: String(idx + 1),
      name: fullTitle,
      sellerItemId: item.sku || undefined,
      quantity: qty,
      unitCode: 'H87', // UN/ECE Rec 20 Piece
      netUnitPrice,
      allowancesCharges: lineAllowances,
      lineTotalCents: netLineCents,
      vatCategoryCode: vatCategory,
      vatRatePercent: vatRate,
    };
  });

  // Shipping charges -> BG-21 Document-level Charges
  const documentCharges: AllowanceCharge[] = [];
  for (const ship of order.shipping_lines ?? []) {
    const rawShipCents = toCents(ship.discounted_price ?? ship.price);
    if (rawShipCents <= 0) continue;

    let shipCategory: VatCategoryCode = taxDecision.vatCategoryCode;
    let shipRate = taxDecision.vatRatePercent;
    if (
      taxDecision.taxRegime === 'DOMESTIC' &&
      ship.tax_lines &&
      ship.tax_lines.length > 0 &&
      ship.tax_lines[0]!.rate > 0
    ) {
      shipRate = Number((ship.tax_lines[0]!.rate * 100).toFixed(2));
      shipCategory = 'S';
    }

    const netShipCents =
      taxesIncluded && shipRate > 0
        ? roundHalfUp(rawShipCents / (1 + shipRate / 100))
        : rawShipCents;

    documentCharges.push({
      isCharge: true,
      amountCents: netShipCents,
      reasonCode: 'FC',
      reason: ship.title || 'Shipping / Freight',
      vatCategoryCode: shipCategory,
      vatRatePercent: shipRate,
    });
  }

  // Order-level residual discounts -> BG-20 Document Allowances (if not already reflected on line items)
  const documentAllowances: AllowanceCharge[] = [];
  const totalOrderDiscountRawCents = toCents(order.total_discounts ?? '0');
  const sumLineDiscountsRawCents = order.line_items.reduce((sum, item) => {
    const alloc = (item.discount_allocations ?? []).reduce((s, da) => s + toCents(da.amount), 0);
    return sum + Math.max(toCents(item.total_discount ?? '0'), alloc);
  }, 0);
  const residualOrderDiscountRaw = totalOrderDiscountRawCents - sumLineDiscountsRawCents;
  if (residualOrderDiscountRaw > 0) {
    const primaryLine = lines[0];
    const discCat = primaryLine?.vatCategoryCode ?? taxDecision.vatCategoryCode;
    const discRate = primaryLine?.vatRatePercent ?? taxDecision.vatRatePercent;
    const netAllowanceCents =
      taxesIncluded && discRate > 0
        ? roundHalfUp(residualOrderDiscountRaw / (1 + discRate / 100))
        : residualOrderDiscountRaw;
    if (netAllowanceCents > 0) {
      documentAllowances.push({
        isCharge: false,
        amountCents: netAllowanceCents,
        reasonCode: '95',
        reason: 'Order discount',
        vatCategoryCode: discCat,
        vatRatePercent: discRate,
      });
    }
  }

  const isPaid =
    (order.financial_status ?? '').toLowerCase() === 'paid' ||
    (order.financial_status ?? '').toLowerCase() === 'partially_refunded';

  const calc = calculateInvoiceTotals({
    lines,
    documentAllowances,
    documentCharges,
    prepaidCents: 0,
    language,
  });

  // If Shopify already captured full payment online, reflect TotalPrepaidAmount (BT-113) so DuePayable = 0.00
  const totals = isPaid
    ? {
        ...calc.totals,
        prepaidCents: calc.totals.grandTotalCents,
        duePayableCents: 0,
      }
    : calc.totals;

  const paymentTermsDescription = isPaid
    ? language === 'de'
      ? 'Betrag bereits vollständig online über Shopify bezahlt.'
      : language === 'fr'
        ? 'Montant déjà réglé intégralement en ligne via Shopify.'
        : 'Invoice paid in full via Shopify Checkout.'
    : language === 'de'
      ? `Zahlbar innerhalb von ${shop.defaultPaymentTermsDays} Tagen ohne Abzug.`
      : language === 'fr'
        ? `Payable sous ${shop.defaultPaymentTermsDays} jours net.`
        : `Payment due within ${shop.defaultPaymentTermsDays} days net.`;

  const notes = [];
  if (taxDecision.exemptionReason) {
    notes.push({ subjectCode: 'AAI', content: taxDecision.exemptionReason });
  }

  return {
    invoiceNumber,
    issueDate,
    typeCode: '380',
    currencyCode: (order.currency || 'EUR').toUpperCase(),
    dueDate,
    buyerReference: b2bMeta.leitwegId || order.name || String(order.id),
    orderReference: order.name,
    paymentTermsDescription,
    deliveryDate: issueDate,
    notes,
    seller: shop.seller,
    buyer,
    paymentMeans: {
      typeCode: '58', // SEPA Credit Transfer (valid for XRechnung BR-DE-19 with seller IBAN)
      information: isPaid ? 'Paid online / SEPA reference' : 'SEPA Credit Transfer',
      paymentReference: `${invoiceNumber} / ${order.name}`,
      iban: shop.iban,
      accountName: shop.accountName || shop.seller.name,
      bic: shop.bic,
    },
    lines,
    documentAllowances: documentAllowances.length > 0 ? documentAllowances : undefined,
    documentCharges: documentCharges.length > 0 ? documentCharges : undefined,
    taxBreakdowns: calc.taxBreakdowns,
    totals,
    language,
    taxRegime: taxDecision.taxRegime,
  };
}

/**
 * Converts a Shopify Refund webhook payload + the original finalized InvoiceDocument
 * into an EN 16931 Credit Note (`TypeCode 381`) referencing the original invoice (`BT-25`, `BT-26`).
 */
export function mapShopifyRefundToCreditNote(params: {
  refund: ShopifyRefundPayload;
  originalInvoice: InvoiceDocument;
  creditNoteNumber: string;
}): InvoiceDocument {
  const { refund, originalInvoice, creditNoteNumber } = params;
  const issueDate = extractDateOnly(refund.created_at);

  const lines: InvoiceLine[] = [];
  const refundItems = refund.refund_line_items ?? [];

  if (refundItems.length > 0) {
    refundItems.forEach((ri, idx) => {
      // Match original invoice line by SKU, title, or fallback to first line's tax regime
      const matchedOrig =
        originalInvoice.lines.find(
          (l) =>
            (ri.line_item?.sku && l.sellerItemId === ri.line_item.sku) ||
            (ri.line_item?.title && l.name.startsWith(ri.line_item.title)),
        ) ?? originalInvoice.lines[0];

      const qty = ri.quantity > 0 ? ri.quantity : 1;
      const vatCategory = matchedOrig?.vatCategoryCode ?? 'S';
      const vatRate = matchedOrig?.vatRatePercent ?? 0;

      let netLineCents = toCents(ri.subtotal);
      const refundTaxCents = toCents(ri.total_tax);
      // If Shopify sends tax-inclusive subtotal with non-zero tax and subtotal already excludes/includes tax:
      // In Shopify REST webhooks, refund_line_item.subtotal is pre-tax when total_tax > 0 unless net matches original unit price.
      if (matchedOrig && Math.abs(netLineCents - roundHalfUp(matchedOrig.netUnitPrice * qty * 100)) <= 2) {
        netLineCents = roundHalfUp(matchedOrig.netUnitPrice * qty * 100);
      } else if (refundTaxCents > 0 && vatRate > 0) {
        // Verify whether subtotal is already net (within 2c of subtotal*rate) vs gross
        const taxIfNet = roundHalfUp((netLineCents * vatRate) / 100);
        const netFromGross = roundHalfUp(netLineCents / (1 + vatRate / 100));
        const taxIfGross = netLineCents - netFromGross;
        if (Math.abs(taxIfGross - refundTaxCents) < Math.abs(taxIfNet - refundTaxCents)) {
          netLineCents = netFromGross;
        }
      }

      const netUnitPrice = Number((netLineCents / 100 / qty).toFixed(4));
      const computedLineCents = computeLineTotalCents({
        quantity: qty,
        netUnitPrice,
      });

      lines.push({
        id: String(idx + 1),
        name:
          ri.line_item?.title
            ? `Refund: ${ri.line_item.title}`
            : matchedOrig
              ? `Refund: ${matchedOrig.name}`
              : `Refunded item #${ri.line_item_id}`,
        sellerItemId: ri.line_item?.sku ?? matchedOrig?.sellerItemId,
        quantity: qty,
        unitCode: matchedOrig?.unitCode ?? 'H87',
        netUnitPrice,
        lineTotalCents: computedLineCents,
        vatCategoryCode: vatCategory,
        vatRatePercent: vatRate,
      });
    });
  } else {
    // Full/adjustment-only refund fallback (e.g. shipping or lump-sum refund)
    const adjList = refund.order_adjustments ?? [];
    const primaryTax = originalInvoice.taxBreakdowns[0] ?? {
      categoryCode: 'S' as VatCategoryCode,
      ratePercent: 19,
    };

    if (adjList.length > 0) {
      adjList.forEach((adj, idx) => {
        const amtCents = Math.abs(toCents(adj.amount));
        if (amtCents === 0) return;
        const unitPrice = Number((amtCents / 100).toFixed(4));
        lines.push({
          id: String(idx + 1),
          name: adj.reason || `Refund adjustment (${adj.kind})`,
          quantity: 1,
          unitCode: 'C62',
          netUnitPrice: unitPrice,
          lineTotalCents: amtCents,
          vatCategoryCode: primaryTax.categoryCode,
          vatRatePercent: primaryTax.ratePercent,
        });
      });
    }

    if (lines.length === 0) {
      // Mirror full original invoice lines as full credit note
      for (const origLine of originalInvoice.lines) {
        lines.push({ ...origLine });
      }
    }
  }

  // Handle shipping refund adjustments alongside line item refunds
  const documentCharges: AllowanceCharge[] = [];
  for (const adj of refund.order_adjustments ?? []) {
    if (adj.kind === 'shipping_refund' && refundItems.length > 0) {
      const shipCents = Math.abs(toCents(adj.amount));
      if (shipCents > 0) {
        const primaryTax = originalInvoice.taxBreakdowns[0] ?? {
          categoryCode: 'S' as VatCategoryCode,
          ratePercent: 19,
        };
        documentCharges.push({
          isCharge: true,
          amountCents: shipCents,
          reasonCode: 'FC',
          reason: adj.reason || 'Shipping refund',
          vatCategoryCode: primaryTax.categoryCode,
          vatRatePercent: primaryTax.ratePercent,
        });
      }
    }
  }

  const calc = calculateInvoiceTotals({
    lines,
    documentCharges,
    prepaidCents: 0,
    language: originalInvoice.language,
  });

  const noteText =
    refund.note?.trim() ||
    (originalInvoice.language === 'de'
      ? `Gutschrift / Stornorechnung zu Rechnung ${originalInvoice.invoiceNumber}.`
      : originalInvoice.language === 'fr'
        ? `Avoir relatif à la facture ${originalInvoice.invoiceNumber}.`
        : `Credit Note referencing Invoice ${originalInvoice.invoiceNumber}.`);

  return {
    invoiceNumber: creditNoteNumber,
    issueDate,
    typeCode: '381', // UNTDID 1001 Credit Note
    currencyCode: originalInvoice.currencyCode,
    dueDate: issueDate,
    buyerReference: originalInvoice.buyerReference,
    orderReference: originalInvoice.orderReference,
    paymentTermsDescription:
      originalInvoice.language === 'de'
        ? 'Erstattung erfolgt auf das ursprüngliche Zahlungsmittel.'
        : originalInvoice.language === 'fr'
          ? 'Remboursement effectué sur le moyen de paiement d’origine.'
          : 'Refund credited to original payment method.',
    deliveryDate: issueDate,
    notes: [{ subjectCode: 'AAI', content: noteText }],
    precedingInvoices: [
      {
        invoiceNumber: originalInvoice.invoiceNumber,
        issueDate: originalInvoice.issueDate,
      },
    ],
    seller: originalInvoice.seller,
    buyer: originalInvoice.buyer,
    paymentMeans: {
      ...originalInvoice.paymentMeans,
      paymentReference: `${creditNoteNumber} / Ref ${originalInvoice.invoiceNumber}`,
    },
    lines,
    documentCharges: documentCharges.length > 0 ? documentCharges : undefined,
    taxBreakdowns: calc.taxBreakdowns,
    totals: calc.totals,
    language: originalInvoice.language,
    taxRegime: originalInvoice.taxRegime,
  };
}
