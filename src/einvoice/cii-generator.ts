import type {
  AllowanceCharge,
  EinvoiceProfile,
  InvoiceDocument,
  InvoiceLine,
  PostalAddress,
  TaxBreakdown,
  TradeContact,
} from '../types/invoice.js';
import { centsToDecimal, formatPrice, formatQuantity } from './money.js';

export const XRECHNUNG_3_0_GUIDELINE_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const ZUGFERD_EN16931_GUIDELINE_ID = 'urn:cen.eu:en16931:2017';
export const PEPPOL_BUSINESS_PROCESS_ID =
  'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Convert ISO YYYY-MM-DD date string to UN/CEFACT CII DateTimeString format="102" (YYYYMMDD).
 */
export function toCiiDate102(isoDate: string): string {
  const cleaned = isoDate.trim();
  if (/^\d{8}$/.test(cleaned)) return cleaned;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid ISO date for CII format 102: "${isoDate}"`);
  }
  return `${match[1]}${match[2]}${match[3]}`;
}

function renderPostalAddress(address: PostalAddress, indent: string): string {
  const lines: string[] = [];
  lines.push(`${indent}<ram:PostalTradeAddress>`);
  lines.push(`${indent}  <ram:PostcodeCode>${escapeXml(address.postalCode)}</ram:PostcodeCode>`);
  lines.push(`${indent}  <ram:LineOne>${escapeXml(address.line1)}</ram:LineOne>`);
  if (address.line2) {
    lines.push(`${indent}  <ram:LineTwo>${escapeXml(address.line2)}</ram:LineTwo>`);
  }
  lines.push(`${indent}  <ram:CityName>${escapeXml(address.city)}</ram:CityName>`);
  lines.push(
    `${indent}  <ram:CountryID>${escapeXml(address.countryCode.toUpperCase())}</ram:CountryID>`,
  );
  if (address.subdivision) {
    lines.push(
      `${indent}  <ram:CountrySubDivisionName>${escapeXml(address.subdivision)}</ram:CountrySubDivisionName>`,
    );
  }
  lines.push(`${indent}</ram:PostalTradeAddress>`);
  return lines.join('\n');
}

function renderContact(contact: TradeContact, indent: string): string {
  const lines: string[] = [];
  lines.push(`${indent}<ram:DefinedTradeContact>`);
  lines.push(`${indent}  <ram:PersonName>${escapeXml(contact.name)}</ram:PersonName>`);
  lines.push(`${indent}  <ram:TelephoneUniversalCommunication>`);
  lines.push(
    `${indent}    <ram:CompleteNumber>${escapeXml(contact.phone)}</ram:CompleteNumber>`,
  );
  lines.push(`${indent}  </ram:TelephoneUniversalCommunication>`);
  lines.push(`${indent}  <ram:EmailURIUniversalCommunication>`);
  lines.push(`${indent}    <ram:URIID>${escapeXml(contact.email)}</ram:URIID>`);
  lines.push(`${indent}  </ram:EmailURIUniversalCommunication>`);
  lines.push(`${indent}</ram:DefinedTradeContact>`);
  return lines.join('\n');
}

function renderLineAllowanceCharge(ac: AllowanceCharge, indent: string): string {
  const lines: string[] = [];
  lines.push(`${indent}<ram:SpecifiedTradeAllowanceCharge>`);
  lines.push(`${indent}  <ram:ChargeIndicator>`);
  lines.push(
    `${indent}    <udt:Indicator>${ac.isCharge ? 'true' : 'false'}</udt:Indicator>`,
  );
  lines.push(`${indent}  </ram:ChargeIndicator>`);
  lines.push(
    `${indent}  <ram:ActualAmount>${centsToDecimal(ac.amountCents)}</ram:ActualAmount>`,
  );
  if (ac.reasonCode) {
    lines.push(`${indent}  <ram:ReasonCode>${escapeXml(ac.reasonCode)}</ram:ReasonCode>`);
  }
  if (ac.reason) {
    lines.push(`${indent}  <ram:Reason>${escapeXml(ac.reason)}</ram:Reason>`);
  }
  lines.push(`${indent}</ram:SpecifiedTradeAllowanceCharge>`);
  return lines.join('\n');
}

function renderDocumentAllowanceCharge(ac: AllowanceCharge, indent: string): string {
  const lines: string[] = [];
  lines.push(`${indent}<ram:SpecifiedTradeAllowanceCharge>`);
  lines.push(`${indent}  <ram:ChargeIndicator>`);
  lines.push(
    `${indent}    <udt:Indicator>${ac.isCharge ? 'true' : 'false'}</udt:Indicator>`,
  );
  lines.push(`${indent}  </ram:ChargeIndicator>`);
  lines.push(
    `${indent}  <ram:ActualAmount>${centsToDecimal(ac.amountCents)}</ram:ActualAmount>`,
  );
  if (ac.reasonCode) {
    lines.push(`${indent}  <ram:ReasonCode>${escapeXml(ac.reasonCode)}</ram:ReasonCode>`);
  }
  if (ac.reason) {
    lines.push(`${indent}  <ram:Reason>${escapeXml(ac.reason)}</ram:Reason>`);
  }
  const cat = ac.vatCategoryCode ?? 'S';
  lines.push(`${indent}  <ram:CategoryTradeTax>`);
  lines.push(`${indent}    <ram:TypeCode>VAT</ram:TypeCode>`);
  lines.push(`${indent}    <ram:CategoryCode>${escapeXml(cat)}</ram:CategoryCode>`);
  if (cat !== 'O') {
    lines.push(
      `${indent}    <ram:RateApplicablePercent>${(ac.vatRatePercent ?? 0).toFixed(2)}</ram:RateApplicablePercent>`,
    );
  }
  lines.push(`${indent}  </ram:CategoryTradeTax>`);
  lines.push(`${indent}</ram:SpecifiedTradeAllowanceCharge>`);
  return lines.join('\n');
}

function renderLineItem(line: InvoiceLine): string {
  const out: string[] = [];
  out.push('    <ram:IncludedSupplyChainTradeLineItem>');
  // 1. AssociatedDocumentLineDocument (BT-126, BT-127)
  out.push('      <ram:AssociatedDocumentLineDocument>');
  out.push(`        <ram:LineID>${escapeXml(line.id)}</ram:LineID>`);
  if (line.note) {
    out.push('        <ram:IncludedNote>');
    out.push(`          <ram:Content>${escapeXml(line.note)}</ram:Content>`);
    out.push('        </ram:IncludedNote>');
  }
  out.push('      </ram:AssociatedDocumentLineDocument>');

  // 2. SpecifiedTradeProduct (BG-31: BT-153..BT-157)
  out.push('      <ram:SpecifiedTradeProduct>');
  if (line.globalId) {
    out.push(
      `        <ram:GlobalID schemeID="${escapeXml(line.globalId.schemeId)}">${escapeXml(line.globalId.value)}</ram:GlobalID>`,
    );
  }
  if (line.sellerItemId) {
    out.push(
      `        <ram:SellerAssignedID>${escapeXml(line.sellerItemId)}</ram:SellerAssignedID>`,
    );
  }
  if (line.buyerItemId) {
    out.push(
      `        <ram:BuyerAssignedID>${escapeXml(line.buyerItemId)}</ram:BuyerAssignedID>`,
    );
  }
  out.push(`        <ram:Name>${escapeXml(line.name)}</ram:Name>`);
  if (line.description) {
    out.push(`        <ram:Description>${escapeXml(line.description)}</ram:Description>`);
  }
  out.push('      </ram:SpecifiedTradeProduct>');

  // 3. SpecifiedLineTradeAgreement (BG-29: BT-146..BT-150)
  out.push('      <ram:SpecifiedLineTradeAgreement>');
  if (line.grossUnitPrice !== undefined) {
    out.push('        <ram:GrossPriceProductTradePrice>');
    out.push(
      `          <ram:ChargeAmount>${formatPrice(line.grossUnitPrice)}</ram:ChargeAmount>`,
    );
    if (line.unitPriceDiscount !== undefined && line.unitPriceDiscount > 0) {
      out.push('          <ram:AppliedTradeAllowanceCharge>');
      out.push('            <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>');
      out.push(
        `            <ram:ActualAmount>${formatPrice(line.unitPriceDiscount)}</ram:ActualAmount>`,
      );
      out.push('          </ram:AppliedTradeAllowanceCharge>');
    }
    out.push('        </ram:GrossPriceProductTradePrice>');
  }
  out.push('        <ram:NetPriceProductTradePrice>');
  out.push(`          <ram:ChargeAmount>${formatPrice(line.netUnitPrice)}</ram:ChargeAmount>`);
  if (line.priceBasisQuantity !== undefined && line.priceBasisQuantity !== 1) {
    out.push(
      `          <ram:BasisQuantity unitCode="${escapeXml(line.unitCode)}">${formatQuantity(line.priceBasisQuantity)}</ram:BasisQuantity>`,
    );
  }
  out.push('        </ram:NetPriceProductTradePrice>');
  out.push('      </ram:SpecifiedLineTradeAgreement>');

  // 4. SpecifiedLineTradeDelivery (BT-129, BT-130)
  out.push('      <ram:SpecifiedLineTradeDelivery>');
  out.push(
    `        <ram:BilledQuantity unitCode="${escapeXml(line.unitCode)}">${formatQuantity(line.quantity)}</ram:BilledQuantity>`,
  );
  out.push('      </ram:SpecifiedLineTradeDelivery>');

  // 5. SpecifiedLineTradeSettlement (BG-30, BG-26, BG-27/28, BT-131)
  out.push('      <ram:SpecifiedLineTradeSettlement>');
  out.push('        <ram:ApplicableTradeTax>');
  out.push('          <ram:TypeCode>VAT</ram:TypeCode>');
  out.push(
    `          <ram:CategoryCode>${escapeXml(line.vatCategoryCode)}</ram:CategoryCode>`,
  );
  if (line.vatCategoryCode !== 'O') {
    out.push(
      `          <ram:RateApplicablePercent>${line.vatRatePercent.toFixed(2)}</ram:RateApplicablePercent>`,
    );
  }
  out.push('        </ram:ApplicableTradeTax>');
  if (line.periodStartDate || line.periodEndDate) {
    out.push('        <ram:BillingSpecifiedPeriod>');
    if (line.periodStartDate) {
      out.push('          <ram:StartDateTime>');
      out.push(
        `            <udt:DateTimeString format="102">${toCiiDate102(line.periodStartDate)}</udt:DateTimeString>`,
      );
      out.push('          </ram:StartDateTime>');
    }
    if (line.periodEndDate) {
      out.push('          <ram:EndDateTime>');
      out.push(
        `            <udt:DateTimeString format="102">${toCiiDate102(line.periodEndDate)}</udt:DateTimeString>`,
      );
      out.push('          </ram:EndDateTime>');
    }
    out.push('        </ram:BillingSpecifiedPeriod>');
  }
  for (const ac of line.allowancesCharges ?? []) {
    out.push(renderLineAllowanceCharge(ac, '        '));
  }
  out.push('        <ram:SpecifiedTradeSettlementLineMonetarySummation>');
  out.push(
    `          <ram:LineTotalAmount>${centsToDecimal(line.lineTotalCents)}</ram:LineTotalAmount>`,
  );
  out.push('        </ram:SpecifiedTradeSettlementLineMonetarySummation>');
  out.push('      </ram:SpecifiedLineTradeSettlement>');
  out.push('    </ram:IncludedSupplyChainTradeLineItem>');
  return out.join('\n');
}

function renderTaxBreakdown(tb: TaxBreakdown): string {
  const out: string[] = [];
  out.push('      <ram:ApplicableTradeTax>');
  out.push(
    `        <ram:CalculatedAmount>${centsToDecimal(tb.taxCents)}</ram:CalculatedAmount>`,
  );
  out.push('        <ram:TypeCode>VAT</ram:TypeCode>');
  if (tb.exemptionReason) {
    out.push(
      `        <ram:ExemptionReason>${escapeXml(tb.exemptionReason)}</ram:ExemptionReason>`,
    );
  }
  out.push(
    `        <ram:BasisAmount>${centsToDecimal(tb.basisCents)}</ram:BasisAmount>`,
  );
  out.push(`        <ram:CategoryCode>${escapeXml(tb.categoryCode)}</ram:CategoryCode>`);
  if (tb.exemptionReasonCode) {
    out.push(
      `        <ram:ExemptionReasonCode>${escapeXml(tb.exemptionReasonCode)}</ram:ExemptionReasonCode>`,
    );
  }
  if (tb.categoryCode !== 'O') {
    out.push(
      `        <ram:RateApplicablePercent>${tb.ratePercent.toFixed(2)}</ram:RateApplicablePercent>`,
    );
  }
  out.push('      </ram:ApplicableTradeTax>');
  return out.join('\n');
}

/**
 * Generates standards-compliant UN/CEFACT CII D16B XML (CrossIndustryInvoice)
 * supporting both XRechnung 3.0.2 and ZUGFeRD 2.3 / Factur-X (EN 16931 profile).
 * Strictly obeys CII D16B XSD element sequence ordering.
 */
export function generateCiiXml(
  doc: InvoiceDocument,
  profile: EinvoiceProfile = 'XRECHNUNG_3_0',
): string {
  const guidelineId =
    profile === 'XRECHNUNG_3_0'
      ? XRECHNUNG_3_0_GUIDELINE_ID
      : ZUGFERD_EN16931_GUIDELINE_ID;

  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
  );

  // 1. ExchangedDocumentContext (BG-2: BT-23, BT-24)
  lines.push('  <rsm:ExchangedDocumentContext>');
  if (profile === 'XRECHNUNG_3_0') {
    lines.push('    <ram:BusinessProcessSpecifiedDocumentContextParameter>');
    lines.push(`      <ram:ID>${PEPPOL_BUSINESS_PROCESS_ID}</ram:ID>`);
    lines.push('    </ram:BusinessProcessSpecifiedDocumentContextParameter>');
  }
  lines.push('    <ram:GuidelineSpecifiedDocumentContextParameter>');
  lines.push(`      <ram:ID>${guidelineId}</ram:ID>`);
  lines.push('    </ram:GuidelineSpecifiedDocumentContextParameter>');
  lines.push('  </rsm:ExchangedDocumentContext>');

  // 2. ExchangedDocument (BT-1, BT-2, BT-3, BG-1)
  lines.push('  <rsm:ExchangedDocument>');
  lines.push(`    <ram:ID>${escapeXml(doc.invoiceNumber)}</ram:ID>`);
  lines.push(`    <ram:TypeCode>${escapeXml(doc.typeCode)}</ram:TypeCode>`);
  lines.push('    <ram:IssueDateTime>');
  lines.push(
    `      <udt:DateTimeString format="102">${toCiiDate102(doc.issueDate)}</udt:DateTimeString>`,
  );
  lines.push('    </ram:IssueDateTime>');

  const allNotes = [...(doc.notes ?? [])];
  if (doc.seller.additionalLegalInfo) {
    const alreadyHasReg = allNotes.some((n) => n.subjectCode === 'REG');
    if (!alreadyHasReg) {
      allNotes.push({
        subjectCode: 'REG',
        content: doc.seller.additionalLegalInfo,
      });
    }
  }
  for (const note of allNotes) {
    lines.push('    <ram:IncludedNote>');
    lines.push(`      <ram:Content>${escapeXml(note.content)}</ram:Content>`);
    if (note.subjectCode) {
      lines.push(`      <ram:SubjectCode>${escapeXml(note.subjectCode)}</ram:SubjectCode>`);
    }
    lines.push('    </ram:IncludedNote>');
  }
  lines.push('  </rsm:ExchangedDocument>');

  // 3. SupplyChainTradeTransaction — STRICT XSD ORDER:
  //    (a) IncludedSupplyChainTradeLineItem+
  //    (b) ApplicableHeaderTradeAgreement
  //    (c) ApplicableHeaderTradeDelivery
  //    (d) ApplicableHeaderTradeSettlement
  lines.push('  <rsm:SupplyChainTradeTransaction>');

  // (a) Line Items (BG-25)
  for (const item of doc.lines) {
    lines.push(renderLineItem(item));
  }

  // (b) ApplicableHeaderTradeAgreement
  lines.push('    <ram:ApplicableHeaderTradeAgreement>');
  if (doc.buyerReference) {
    lines.push(
      `      <ram:BuyerReference>${escapeXml(doc.buyerReference)}</ram:BuyerReference>`,
    );
  }

  // SellerTradeParty (BG-4)
  lines.push('      <ram:SellerTradeParty>');
  if (doc.seller.sellerId) {
    lines.push(`        <ram:ID>${escapeXml(doc.seller.sellerId)}</ram:ID>`);
  }
  lines.push(`        <ram:Name>${escapeXml(doc.seller.name)}</ram:Name>`);
  if (doc.seller.legalRegistrationId || doc.seller.tradingName) {
    lines.push('        <ram:SpecifiedLegalOrganization>');
    if (doc.seller.legalRegistrationId) {
      lines.push(
        `          <ram:ID>${escapeXml(doc.seller.legalRegistrationId)}</ram:ID>`,
      );
    }
    if (doc.seller.tradingName) {
      lines.push(
        `          <ram:TradingBusinessName>${escapeXml(doc.seller.tradingName)}</ram:TradingBusinessName>`,
      );
    }
    lines.push('        </ram:SpecifiedLegalOrganization>');
  }
  lines.push(renderContact(doc.seller.contact, '        '));
  lines.push(renderPostalAddress(doc.seller.address, '        '));
  lines.push('        <ram:URIUniversalCommunication>');
  lines.push(
    `          <ram:URIID schemeID="${escapeXml(doc.seller.electronicAddress.schemeId)}">${escapeXml(doc.seller.electronicAddress.value)}</ram:URIID>`,
  );
  lines.push('        </ram:URIUniversalCommunication>');
  if (doc.seller.vatId) {
    lines.push('        <ram:SpecifiedTaxRegistration>');
    lines.push(
      `          <ram:ID schemeID="VA">${escapeXml(doc.seller.vatId.toUpperCase())}</ram:ID>`,
    );
    lines.push('        </ram:SpecifiedTaxRegistration>');
  }
  if (doc.seller.taxRegistrationId) {
    lines.push('        <ram:SpecifiedTaxRegistration>');
    lines.push(
      `          <ram:ID schemeID="FC">${escapeXml(doc.seller.taxRegistrationId)}</ram:ID>`,
    );
    lines.push('        </ram:SpecifiedTaxRegistration>');
  }
  lines.push('      </ram:SellerTradeParty>');

  // BuyerTradeParty (BG-7)
  lines.push('      <ram:BuyerTradeParty>');
  if (doc.buyer.buyerId) {
    lines.push(`        <ram:ID>${escapeXml(doc.buyer.buyerId)}</ram:ID>`);
  }
  lines.push(`        <ram:Name>${escapeXml(doc.buyer.name)}</ram:Name>`);
  if (doc.buyer.legalRegistrationId || doc.buyer.tradingName) {
    lines.push('        <ram:SpecifiedLegalOrganization>');
    if (doc.buyer.legalRegistrationId) {
      lines.push(
        `          <ram:ID>${escapeXml(doc.buyer.legalRegistrationId)}</ram:ID>`,
      );
    }
    if (doc.buyer.tradingName) {
      lines.push(
        `          <ram:TradingBusinessName>${escapeXml(doc.buyer.tradingName)}</ram:TradingBusinessName>`,
      );
    }
    lines.push('        </ram:SpecifiedLegalOrganization>');
  }
  if (doc.buyer.contact) {
    lines.push(renderContact(doc.buyer.contact, '        '));
  }
  lines.push(renderPostalAddress(doc.buyer.address, '        '));
  if (doc.buyer.electronicAddress) {
    lines.push('        <ram:URIUniversalCommunication>');
    lines.push(
      `          <ram:URIID schemeID="${escapeXml(doc.buyer.electronicAddress.schemeId)}">${escapeXml(doc.buyer.electronicAddress.value)}</ram:URIID>`,
    );
    lines.push('        </ram:URIUniversalCommunication>');
  }
  if (doc.buyer.vatId) {
    lines.push('        <ram:SpecifiedTaxRegistration>');
    lines.push(
      `          <ram:ID schemeID="VA">${escapeXml(doc.buyer.vatId.toUpperCase())}</ram:ID>`,
    );
    lines.push('        </ram:SpecifiedTaxRegistration>');
  }
  lines.push('      </ram:BuyerTradeParty>');

  if (doc.orderReference) {
    lines.push('      <ram:BuyerOrderReferencedDocument>');
    lines.push(
      `        <ram:IssuerAssignedID>${escapeXml(doc.orderReference)}</ram:IssuerAssignedID>`,
    );
    lines.push('      </ram:BuyerOrderReferencedDocument>');
  }
  if (doc.contractReference) {
    lines.push('      <ram:ContractReferencedDocument>');
    lines.push(
      `        <ram:IssuerAssignedID>${escapeXml(doc.contractReference)}</ram:IssuerAssignedID>`,
    );
    lines.push('      </ram:ContractReferencedDocument>');
  }
  lines.push('    </ram:ApplicableHeaderTradeAgreement>');

  // (c) ApplicableHeaderTradeDelivery (BG-13: BT-72)
  lines.push('    <ram:ApplicableHeaderTradeDelivery>');
  lines.push('      <ram:ActualDeliverySupplyChainEvent>');
  lines.push('        <ram:OccurrenceDateTime>');
  lines.push(
    `          <udt:DateTimeString format="102">${toCiiDate102(doc.deliveryDate)}</udt:DateTimeString>`,
  );
  lines.push('        </ram:OccurrenceDateTime>');
  lines.push('      </ram:ActualDeliverySupplyChainEvent>');
  lines.push('    </ram:ApplicableHeaderTradeDelivery>');

  // (d) ApplicableHeaderTradeSettlement (BG-19)
  lines.push('    <ram:ApplicableHeaderTradeSettlement>');
  if (doc.paymentMeans.paymentReference) {
    lines.push(
      `      <ram:PaymentReference>${escapeXml(doc.paymentMeans.paymentReference)}</ram:PaymentReference>`,
    );
  }
  lines.push(
    `      <ram:InvoiceCurrencyCode>${escapeXml(doc.currencyCode.toUpperCase())}</ram:InvoiceCurrencyCode>`,
  );

  // PaymentMeans (BG-16)
  lines.push('      <ram:SpecifiedTradeSettlementPaymentMeans>');
  lines.push(
    `        <ram:TypeCode>${escapeXml(doc.paymentMeans.typeCode)}</ram:TypeCode>`,
  );
  if (doc.paymentMeans.information) {
    lines.push(
      `        <ram:Information>${escapeXml(doc.paymentMeans.information)}</ram:Information>`,
    );
  }
  if (doc.paymentMeans.iban) {
    lines.push('        <ram:PayeePartyCreditorFinancialAccount>');
    lines.push(
      `          <ram:IBANID>${escapeXml(doc.paymentMeans.iban.replace(/\s+/g, '').toUpperCase())}</ram:IBANID>`,
    );
    if (doc.paymentMeans.accountName) {
      lines.push(
        `          <ram:AccountName>${escapeXml(doc.paymentMeans.accountName)}</ram:AccountName>`,
      );
    }
    lines.push('        </ram:PayeePartyCreditorFinancialAccount>');
  }
  if (doc.paymentMeans.bic) {
    lines.push('        <ram:PayeeSpecifiedCreditorFinancialInstitution>');
    lines.push(
      `          <ram:BICID>${escapeXml(doc.paymentMeans.bic.replace(/\s+/g, '').toUpperCase())}</ram:BICID>`,
    );
    lines.push('        </ram:PayeeSpecifiedCreditorFinancialInstitution>');
  }
  lines.push('      </ram:SpecifiedTradeSettlementPaymentMeans>');

  // ApplicableTradeTax (BG-23)
  for (const tb of doc.taxBreakdowns) {
    lines.push(renderTaxBreakdown(tb));
  }

  // BillingSpecifiedPeriod (BG-14)
  if (doc.billingPeriodStart || doc.billingPeriodEnd) {
    lines.push('      <ram:BillingSpecifiedPeriod>');
    if (doc.billingPeriodStart) {
      lines.push('        <ram:StartDateTime>');
      lines.push(
        `          <udt:DateTimeString format="102">${toCiiDate102(doc.billingPeriodStart)}</udt:DateTimeString>`,
      );
      lines.push('        </ram:StartDateTime>');
    }
    if (doc.billingPeriodEnd) {
      lines.push('        <ram:EndDateTime>');
      lines.push(
        `          <udt:DateTimeString format="102">${toCiiDate102(doc.billingPeriodEnd)}</udt:DateTimeString>`,
      );
      lines.push('        </ram:EndDateTime>');
    }
    lines.push('      </ram:BillingSpecifiedPeriod>');
  }

  // Document-level Allowances & Charges (BG-20 / BG-21)
  for (const allowance of doc.documentAllowances ?? []) {
    lines.push(renderDocumentAllowanceCharge({ ...allowance, isCharge: false }, '      '));
  }
  for (const charge of doc.documentCharges ?? []) {
    lines.push(renderDocumentAllowanceCharge({ ...charge, isCharge: true }, '      '));
  }

  // Payment Terms (BT-20, BT-9)
  if (doc.paymentTermsDescription || doc.dueDate) {
    lines.push('      <ram:SpecifiedTradePaymentTerms>');
    if (doc.paymentTermsDescription) {
      lines.push(
        `        <ram:Description>${escapeXml(doc.paymentTermsDescription)}</ram:Description>`,
      );
    }
    if (doc.dueDate) {
      lines.push('        <ram:DueDateDateTime>');
      lines.push(
        `          <udt:DateTimeString format="102">${toCiiDate102(doc.dueDate)}</udt:DateTimeString>`,
      );
      lines.push('        </ram:DueDateDateTime>');
    }
    lines.push('      </ram:SpecifiedTradePaymentTerms>');
  }

  // Monetary Summation (BG-22: BT-106..BT-115)
  lines.push('      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>');
  lines.push(
    `        <ram:LineTotalAmount>${centsToDecimal(doc.totals.lineTotalCents)}</ram:LineTotalAmount>`,
  );
  lines.push(
    `        <ram:ChargeTotalAmount>${centsToDecimal(doc.totals.chargeTotalCents)}</ram:ChargeTotalAmount>`,
  );
  lines.push(
    `        <ram:AllowanceTotalAmount>${centsToDecimal(doc.totals.allowanceTotalCents)}</ram:AllowanceTotalAmount>`,
  );
  lines.push(
    `        <ram:TaxBasisTotalAmount>${centsToDecimal(doc.totals.taxBasisTotalCents)}</ram:TaxBasisTotalAmount>`,
  );
  lines.push(
    `        <ram:TaxTotalAmount currencyID="${escapeXml(doc.currencyCode.toUpperCase())}">${centsToDecimal(doc.totals.taxTotalCents)}</ram:TaxTotalAmount>`,
  );
  if (doc.totals.roundingCents !== 0) {
    lines.push(
      `        <ram:RoundingAmount>${centsToDecimal(doc.totals.roundingCents)}</ram:RoundingAmount>`,
    );
  }
  lines.push(
    `        <ram:GrandTotalAmount>${centsToDecimal(doc.totals.grandTotalCents)}</ram:GrandTotalAmount>`,
  );
  if (doc.totals.prepaidCents !== 0) {
    lines.push(
      `        <ram:TotalPrepaidAmount>${centsToDecimal(doc.totals.prepaidCents)}</ram:TotalPrepaidAmount>`,
    );
  }
  lines.push(
    `        <ram:DuePayableAmount>${centsToDecimal(doc.totals.duePayableCents)}</ram:DuePayableAmount>`,
  );
  lines.push('      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>');

  // Preceding Invoice Reference(s) (BG-3: BT-25, BT-26) — Essential for Credit Notes (381)
  for (const ref of doc.precedingInvoices ?? []) {
    lines.push('      <ram:InvoiceReferencedDocument>');
    lines.push(
      `        <ram:IssuerAssignedID>${escapeXml(ref.invoiceNumber)}</ram:IssuerAssignedID>`,
    );
    if (ref.issueDate) {
      lines.push('        <ram:FormattedIssueDateTime>');
      lines.push(
        `          <qdt:DateTimeString format="102">${toCiiDate102(ref.issueDate)}</qdt:DateTimeString>`,
      );
      lines.push('        </ram:FormattedIssueDateTime>');
    }
    lines.push('      </ram:InvoiceReferencedDocument>');
  }

  lines.push('    </ram:ApplicableHeaderTradeSettlement>');
  lines.push('  </rsm:SupplyChainTradeTransaction>');
  lines.push('</rsm:CrossIndustryInvoice>');

  return lines.join('\n') + '\n';
}
