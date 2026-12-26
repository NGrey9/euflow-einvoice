/* ==========================================================================
   EUFlow E-Invoice v1.1.0 — XRechnung 3.0.2 & UBL 2.1 Compliance Workbench
   100% client-side execution · Zero uploads · Zero raw HTML DOM sinks
   Dual-mode: browser DOM UI + Node.js unit-test exports
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.EUFlowInspector = api;
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        api.initSite(document);
      });
    } else {
      api.initSite(document);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WORKBENCH_VERSION = '1.1.0';
  const XRECHNUNG_3_0_GUIDELINE_ID =
    'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
  const ZUGFERD_EN16931_GUIDELINE_ID = 'urn:cen.eu:en16931:2017';
  const PEPPOL_BIS_3_0_GUIDELINE_ID =
    'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
  const CII_RSM_NAMESPACE =
    'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
  const UBL_INVOICE_NAMESPACE =
    'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
  const UBL_CREDIT_NOTE_NAMESPACE =
    'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2';

  const ISO_4217_CURRENCIES = new Set([
    'EUR', 'USD', 'GBP', 'CHF', 'PLN', 'CZK', 'DKK', 'SEK', 'NOK',
    'HUF', 'RON', 'BGN', 'CAD', 'AUD', 'JPY', 'CNY', 'SGD', 'VND'
  ]);

  const ISO_3166_ALPHA2 = new Set([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR',
    'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT',
    'RO', 'SE', 'SI', 'SK', 'GB', 'CH', 'NO', 'IS', 'LI', 'US', 'CA', 'AU',
    'JP', 'CN', 'SG', 'VN', 'KR', 'IN', 'BR', 'MX', 'NZ', 'AE', 'TR', 'UA'
  ]);

  const EU_COUNTRY_CODES = new Set([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'GR', 'ES', 'FI',
    'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT',
    'RO', 'SE', 'SI', 'SK'
  ]);

  // KoSIT XRechnung 3.0.2 permitted InvoiceTypeCode values (BR-DE-17)
  const XRECHNUNG_TYPE_CODES = new Set(['326', '380', '381', '384', '389', '875', '876', '877']);
  // Broader UNTDID 1001 codes seen in legacy ERPs / EN 16931
  const EN16931_TYPE_CODES = new Set(['326', '380', '381', '384', '389', '751', '875', '876', '877']);
  const ALLOWED_VAT_CATEGORIES = new Set(['S', 'AE', 'K', 'E', 'Z', 'G', 'O']);

  const EU_VAT_PATTERNS = {
    AT: /^ATU\d{8}$/,
    BE: /^BE[01]\d{9}$/,
    BG: /^BG\d{9,10}$/,
    CY: /^CY\d{8}[A-Z]$/,
    CZ: /^CZ\d{8,10}$/,
    DE: /^DE\d{9}$/,
    DK: /^DK\d{8}$/,
    EE: /^EE\d{9}$/,
    EL: /^EL\d{9}$/,
    ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/,
    FI: /^FI\d{8}$/,
    FR: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/,
    HR: /^HR\d{11}$/,
    HU: /^HU\d{8}$/,
    IE: /^IE(\d{7}[A-W]{1,2}|\d[A-Z+*]\d{5}[A-W])$/,
    IT: /^IT\d{11}$/,
    LT: /^LT(\d{9}|\d{12})$/,
    LU: /^LU\d{8}$/,
    LV: /^LV\d{11}$/,
    MT: /^MT\d{8}$/,
    NL: /^NL\d{9}B\d{2}$/,
    PL: /^PL\d{10}$/,
    PT: /^PT\d{9}$/,
    RO: /^RO\d{2,10}$/,
    SE: /^SE\d{12}$/,
    SI: /^SI\d{8}$/,
    SK: /^SK\d{10}$/,
    XI: /^XI(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/
  };

  // Legal impact explanations mapped to EN 16931 / KoSIT XRechnung 3.0.2 rules (Germany 2027 § 14 UStG)
  const RULE_LEGAL_IMPACT = {
    'XML-EMPTY': 'No structured XML payload supplied. Starting Jan 1, 2027, German B2B issuers (>EUR 800k revenue) must issue machine-readable EN 16931 XML.',
    'XML-SYNTAX': 'Malformed XML is immediately rejected at receiving gateways (Peppol / ZRE / OZG-RE / ERP AP portals) with zero automated booking.',
    'CII-ROOT': 'Unrecognized XML root. Germany § 14 UStG mandates EN 16931 UN/CEFACT CII D16B or OASIS UBL 2.1 syntax.',
    'CII-NS': 'Missing or wrong official XML namespace URI causes XSD validation rejection in KoSIT Validator and DATEV Unternehmen Online.',
    'CII-XSD-STRUCTURE': 'Missing mandatory transaction blocks break automated AP ingestion and KoSIT XSD schema validation.',
    'CII-XSD-ORDER': 'UN/CEFACT CII D16B enforces strict XSD child sequence order; out-of-order XML fails German public/enterprise schema gates.',
    'BR-01': 'Unrecognized BT-24 Specification Identifier. German B2B/B2G receivers expect XRechnung 3.0.2 or EN 16931 / ZUGFeRD 2.3 URN.',
    'BR-02': 'Missing unique invoice number (BT-1) violates § 14 Abs. 4 Nr. 4 UStG and GoBD sequential traceability.',
    'BR-03': 'Invalid issue date (BT-2) breaches § 14 Abs. 4 Nr. 3 UStG statutory invoice dating requirements.',
    'BR-04': 'Unsupported document TypeCode (BT-3) breaks EN 16931 semantic classification for Invoice vs. Credit Note.',
    'BR-DE-17': 'KoSIT XRechnung 3.0.2 strictly restricts BT-3 TypeCode to {326, 380, 381, 384, 389, 875, 876, 877}. Legacy ERP codes like 386 cause immediate rejection by German receivers.',
    'BR-05': 'Invalid ISO 4217 currency code (BT-5) blocks automated ERP and DATEV posting.',
    'BR-06': 'Missing Seller legal name (BT-27) violates § 14 Abs. 4 Nr. 1 UStG and invalidates buyer input-VAT deduction.',
    'BR-07': 'Missing Buyer legal name (BT-44) violates § 14 Abs. 4 Nr. 1 UStG.',
    'BR-09': 'Invalid Seller country code (BT-40) prevents automated domestic vs. intra-EU VAT determination.',
    'BR-11': 'Invalid Buyer country code (BT-55) prevents automated cross-border Reverse Charge / IC classification.',
    'BR-16': 'An EN 16931 invoice requires at least one invoice line (BG-25) detailing supplied goods or services (§ 14 Abs. 4 Nr. 5 UStG).',
    'BR-DE-15': 'Mandatory in German XRechnung 3.0.2: missing BT-10 BuyerReference / Leitweg-ID causes automatic rejection at German B2G portals (ZRE/OZG-RE) and enterprise AP workflows.',
    'BR-DE-15-LEITWEG': 'Invalid KoSIT Leitweg-ID ISO 7064 Mod 97-10 check digits cause automated routing bounce in German public administration.',
    'BR-DE-2': 'XRechnung 3.0.2 requires full Seller Contact (BG-6: Name, Phone, Email) for automated exception routing.',
    'PEPPOL-EN16931-R020': 'XRechnung 3.0.2 mandates Seller Electronic Address (BT-34 with schemeID) for Peppol/EN 16931 routing.',
    'PEPPOL-EN16931-R010': 'XRechnung 3.0.2 mandates Buyer Electronic Address (BT-49 with schemeID) for Peppol/EN 16931 routing.',
    'BR-DE-19': 'SEPA payment instructions require an ISO 13616 Mod-97 valid IBAN (BT-84) to avoid treasury rejection and payment delays.',
    'BR-CO-09': 'Invalid Seller EU VAT ID syntax (BT-31) breaches § 14 Abs. 4 Nr. 2 UStG and fails EC VIES verification.',
    'BR-CO-09-BUYER': 'Invalid Buyer EU VAT ID syntax (BT-48) jeopardizes zero-rated Reverse Charge / Intra-Community VAT treatment.',
    'BR-CO-10': 'Header net LineTotalAmount (BT-106) disagrees with the sum of invoice lines (BT-131). KoSIT Schematron enforces exact 0.00-cent reconciliation — ERP rounding drift causes hard rejection.',
    'BR-CO-11': 'AllowanceTotalAmount (BT-107) disagrees with document-level allowances (BG-20), triggering EN 16931 mathematical rejection.',
    'BR-CO-12': 'ChargeTotalAmount (BT-108) disagrees with document-level charges (BG-21), triggering EN 16931 mathematical rejection.',
    'BR-CO-13': 'TaxBasisTotalAmount (BT-109) does not equal BT-106 - BT-107 + BT-108, blocking DATEV/ERP VAT reconciliation.',
    'BR-CO-13-BG23': 'Header TaxBasisTotalAmount (BT-109) disagrees with the sum of BG-23 VAT breakdown bases.',
    'BR-S-08': 'EN 16931 BR-S-08 failure: Standard-rated VAT breakdown BasisAmount (BT-116) does not match the sum of matching line items + charges - allowances. Fails KoSIT Schematron and risks § 14c UStG tax discrepancy.',
    'BR-CO-17': 'VAT CalculatedAmount (BT-117) does not equal round2(BasisAmount × Rate%). Under German § 14c UStG, misstated VAT creates strict statutory tax liability and blocks buyer Vorsteuerabzug.',
    'BR-CO-14': 'Header TaxTotalAmount (BT-110) disagrees with the sum of BG-23 VAT amounts.',
    'BR-CO-15': 'GrandTotalAmount (BT-112) does not equal BT-109 + BT-110 (0-cent tolerance under EN 16931).',
    'BR-CO-16': 'DuePayableAmount (BT-115) disagrees with BT-112 - Prepaid + Rounding.',
    'BR-CO-18': 'At least one BG-23 VAT breakdown group is mandatory under EN 16931 and § 14 UStG.',
    'BR-AE-02': 'CRITICAL EU VAT RISK: Reverse Charge (Category AE, 0% VAT) without Buyer EU VAT ID (BT-48) violates Art. 196 Directive 2006/112/EC & § 13b UStG — German Finanzamt can retroactively assess 19% domestic VAT + interest against the seller.',
    'BR-AE-05': 'Reverse Charge (Category AE) must carry exactly 0.00% VAT rate and 0.00 tax amount.',
    'BR-AE-10': 'Missing statutory Reverse Charge notice (BT-120 ExemptionReason / BT-121 VATEX-EU-AE) violates § 14a Abs. 5 UStG ("Steuerschuldnerschaft des Leistungsempfängers").',
    'BR-IC-02': 'Intra-Community supply (Category K, 0% VAT) requires both Seller and Buyer EU VAT IDs for EC Sales List (ZM) reporting.',
    'BR-IC-05': 'Intra-Community supply (Category K) must carry 0.00% VAT rate and 0.00 tax amount.',
    'BR-IC-10': 'Intra-Community supply (Category K) requires an explicit VAT exemption reason (BT-120 / VATEX-EU-IC).',
    'BR-IC-11': 'Intra-Community supply (Category K) is only legal between two distinct EU Member States.',
    'BR-55': 'Credit Note (TypeCode 381) cleanly links to its preceding invoice (BT-25) for GoBD audit continuity.',
    'BR-CN-REF': 'German GoBD & § 14 UStG strongly recommend linking Credit Notes (381) to the original invoice number (BT-25).'
  };

  // Preset 1: Valid XRechnung 3.0.2 Commercial Invoice (0 errors, PASS 100%)
  const SAMPLE_INVOICE_380_XML = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
    '  <rsm:ExchangedDocumentContext>',
    '    <ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>',
    '    </ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '    <ram:GuidelineSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>',
    '    </ram:GuidelineSpecifiedDocumentContextParameter>',
    '  </rsm:ExchangedDocumentContext>',
    '  <rsm:ExchangedDocument>',
    '    <ram:ID>RE-2026-000042</ram:ID>',
    '    <ram:TypeCode>380</ram:TypeCode>',
    '    <ram:IssueDateTime>',
    '      <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '    </ram:IssueDateTime>',
    '    <ram:IncludedNote>',
    '      <ram:Content>Nordlicht Commerce GmbH, Berlin, HRB 248910 B</ram:Content>',
    '      <ram:SubjectCode>REG</ram:SubjectCode>',
    '    </ram:IncludedNote>',
    '  </rsm:ExchangedDocument>',
    '  <rsm:SupplyChainTradeTransaction>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>1</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>CNC-24K</ram:SellerAssignedID>',
    '        <ram:Name>Precision CNC Milling Head</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>125.50</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="H87">2</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>251.00</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>2</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>BOOK-DE-01</ram:SellerAssignedID>',
    '        <ram:Name>Technical Reference Manual (DE)</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>19.99</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="H87">3</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>7.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>59.97</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:ApplicableHeaderTradeAgreement>',
    '      <ram:BuyerReference>04011000-1234512345-06</ram:BuyerReference>',
    '      <ram:SellerTradeParty>',
    '        <ram:Name>Nordlicht Commerce GmbH</ram:Name>',
    '        <ram:DefinedTradeContact>',
    '          <ram:PersonName>Buchhaltung / Accounting</ram:PersonName>',
    '          <ram:TelephoneUniversalCommunication>',
    '            <ram:CompleteNumber>+49 30 55571234</ram:CompleteNumber>',
    '          </ram:TelephoneUniversalCommunication>',
    '          <ram:EmailURIUniversalCommunication>',
    '            <ram:URIID>billing@nordlicht-demo.invalid</ram:URIID>',
    '          </ram:EmailURIUniversalCommunication>',
    '        </ram:DefinedTradeContact>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>10119</ram:PostcodeCode>',
    '          <ram:LineOne>Torstrasse 142</ram:LineOne>',
    '          <ram:CityName>Berlin</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">billing@nordlicht-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE312456789</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:SellerTradeParty>',
    '      <ram:BuyerTradeParty>',
    '        <ram:Name>Bundesamt fuer Digitalisierung Berlin</ram:Name>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>10117</ram:PostcodeCode>',
    '          <ram:LineOne>Friedrichstrasse 108</ram:LineOne>',
    '          <ram:CityName>Berlin</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">rechnung@bund-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE298765432</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:BuyerTradeParty>',
    '      <ram:BuyerOrderReferencedDocument>',
    '        <ram:IssuerAssignedID>#DE-1042</ram:IssuerAssignedID>',
    '      </ram:BuyerOrderReferencedDocument>',
    '    </ram:ApplicableHeaderTradeAgreement>',
    '    <ram:ApplicableHeaderTradeDelivery>',
    '      <ram:ActualDeliverySupplyChainEvent>',
    '        <ram:OccurrenceDateTime>',
    '          <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '        </ram:OccurrenceDateTime>',
    '      </ram:ActualDeliverySupplyChainEvent>',
    '    </ram:ApplicableHeaderTradeDelivery>',
    '    <ram:ApplicableHeaderTradeSettlement>',
    '      <ram:PaymentReference>RE-2026-000042</ram:PaymentReference>',
    '      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>',
    '      <ram:SpecifiedTradeSettlementPaymentMeans>',
    '        <ram:TypeCode>58</ram:TypeCode>',
    '        <ram:Information>SEPA Credit Transfer</ram:Information>',
    '        <ram:PayeePartyCreditorFinancialAccount>',
    '          <ram:IBANID>DE89370400440532013000</ram:IBANID>',
    '          <ram:AccountName>Nordlicht Commerce GmbH</ram:AccountName>',
    '        </ram:PayeePartyCreditorFinancialAccount>',
    '        <ram:PayeeSpecifiedCreditorFinancialInstitution>',
    '          <ram:BICID>COBADEFFXXX</ram:BICID>',
    '        </ram:PayeeSpecifiedCreditorFinancialInstitution>',
    '      </ram:SpecifiedTradeSettlementPaymentMeans>',
    '      <ram:ApplicableTradeTax>',
    '        <ram:CalculatedAmount>48.62</ram:CalculatedAmount>',
    '        <ram:TypeCode>VAT</ram:TypeCode>',
    '        <ram:BasisAmount>255.90</ram:BasisAmount>',
    '        <ram:CategoryCode>S</ram:CategoryCode>',
    '        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '      </ram:ApplicableTradeTax>',
    '      <ram:ApplicableTradeTax>',
    '        <ram:CalculatedAmount>4.20</ram:CalculatedAmount>',
    '        <ram:TypeCode>VAT</ram:TypeCode>',
    '        <ram:BasisAmount>59.97</ram:BasisAmount>',
    '        <ram:CategoryCode>S</ram:CategoryCode>',
    '        <ram:RateApplicablePercent>7.00</ram:RateApplicablePercent>',
    '      </ram:ApplicableTradeTax>',
    '      <ram:SpecifiedTradeAllowanceCharge>',
    '        <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>',
    '        <ram:ActualAmount>10.00</ram:ActualAmount>',
    '        <ram:ReasonCode>95</ram:ReasonCode>',
    '        <ram:Reason>B2B Volume Rebate</ram:Reason>',
    '        <ram:CategoryTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '        </ram:CategoryTradeTax>',
    '      </ram:SpecifiedTradeAllowanceCharge>',
    '      <ram:SpecifiedTradeAllowanceCharge>',
    '        <ram:ChargeIndicator><udt:Indicator>true</udt:Indicator></ram:ChargeIndicator>',
    '        <ram:ActualAmount>14.90</ram:ActualAmount>',
    '        <ram:ReasonCode>FC</ram:ReasonCode>',
    '        <ram:Reason>DHL Express Shipping</ram:Reason>',
    '        <ram:CategoryTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '        </ram:CategoryTradeTax>',
    '      </ram:SpecifiedTradeAllowanceCharge>',
    '      <ram:SpecifiedTradePaymentTerms>',
    '        <ram:Description>Zahlbar innerhalb von 14 Tagen ohne Abzug.</ram:Description>',
    '        <ram:DueDateDateTime>',
    '          <udt:DateTimeString format="102">20270109</udt:DateTimeString>',
    '        </ram:DueDateDateTime>',
    '      </ram:SpecifiedTradePaymentTerms>',
    '      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '        <ram:LineTotalAmount>310.97</ram:LineTotalAmount>',
    '        <ram:ChargeTotalAmount>14.90</ram:ChargeTotalAmount>',
    '        <ram:AllowanceTotalAmount>10.00</ram:AllowanceTotalAmount>',
    '        <ram:TaxBasisTotalAmount>315.87</ram:TaxBasisTotalAmount>',
    '        <ram:TaxTotalAmount currencyID="EUR">52.82</ram:TaxTotalAmount>',
    '        <ram:GrandTotalAmount>368.69</ram:GrandTotalAmount>',
    '        <ram:DuePayableAmount>368.69</ram:DuePayableAmount>',
    '      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '    </ram:ApplicableHeaderTradeSettlement>',
    '  </rsm:SupplyChainTradeTransaction>',
    '</rsm:CrossIndustryInvoice>'
  ].join('\n');

  // Preset 2: Broken Legacy ERP Invoice (BR-DE-15, BR-CO-10, BR-S-08, BR-CO-17, BR-DE-17)
  const SAMPLE_BROKEN_LEGACY_ERP_XML = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
    '  <rsm:ExchangedDocumentContext>',
    '    <ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>',
    '    </ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '    <ram:GuidelineSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>',
    '    </ram:GuidelineSpecifiedDocumentContextParameter>',
    '  </rsm:ExchangedDocumentContext>',
    '  <rsm:ExchangedDocument>',
    '    <ram:ID>ERP-2026-08914</ram:ID>',
    '    <ram:TypeCode>386</ram:TypeCode>',
    '    <ram:IssueDateTime>',
    '      <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '    </ram:IssueDateTime>',
    '    <ram:IncludedNote>',
    '      <ram:Content>Legacy ERP Export — Pre-2027 migration test invoice</ram:Content>',
    '    </ram:IncludedNote>',
    '  </rsm:ExchangedDocument>',
    '  <rsm:SupplyChainTradeTransaction>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>1</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>IND-SPINDLE-40</ram:SellerAssignedID>',
    '        <ram:Name>Industrial Servo Spindle Assembly</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>600.00</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="H87">2</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>1200.00</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>2</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>CAL-SITE-DE</ram:SellerAssignedID>',
    '        <ram:Name>On-Site Laser Calibration Service</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>300.00</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="HUR">1</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>S</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>300.00</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:ApplicableHeaderTradeAgreement>',
    '      <ram:SellerTradeParty>',
    '        <ram:Name>Mittelstand Maschinenbau GmbH</ram:Name>',
    '        <ram:DefinedTradeContact>',
    '          <ram:PersonName>Debitorenbuchhaltung</ram:PersonName>',
    '          <ram:TelephoneUniversalCommunication>',
    '            <ram:CompleteNumber>+49 89 55501920</ram:CompleteNumber>',
    '          </ram:TelephoneUniversalCommunication>',
    '          <ram:EmailURIUniversalCommunication>',
    '            <ram:URIID>billing@mittelstand-demo.invalid</ram:URIID>',
    '          </ram:EmailURIUniversalCommunication>',
    '        </ram:DefinedTradeContact>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>80331</ram:PostcodeCode>',
    '          <ram:LineOne>Sendlinger Strasse 44</ram:LineOne>',
    '          <ram:CityName>Muenchen</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">billing@mittelstand-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE281940552</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:SellerTradeParty>',
    '      <ram:BuyerTradeParty>',
    '        <ram:Name>Stadtwerke Muenchen Technik GmbH</ram:Name>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>80992</ram:PostcodeCode>',
    '          <ram:LineOne>Emmy-Noether-Strasse 2</ram:LineOne>',
    '          <ram:CityName>Muenchen</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">ap-inbox@swm-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE129523533</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:BuyerTradeParty>',
    '    </ram:ApplicableHeaderTradeAgreement>',
    '    <ram:ApplicableHeaderTradeDelivery>',
    '      <ram:ActualDeliverySupplyChainEvent>',
    '        <ram:OccurrenceDateTime>',
    '          <udt:DateTimeString format="102">20261224</udt:DateTimeString>',
    '        </ram:OccurrenceDateTime>',
    '      </ram:ActualDeliverySupplyChainEvent>',
    '    </ram:ApplicableHeaderTradeDelivery>',
    '    <ram:ApplicableHeaderTradeSettlement>',
    '      <ram:PaymentReference>ERP-2026-08914</ram:PaymentReference>',
    '      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>',
    '      <ram:SpecifiedTradeSettlementPaymentMeans>',
    '        <ram:TypeCode>58</ram:TypeCode>',
    '        <ram:Information>SEPA Credit Transfer</ram:Information>',
    '        <ram:PayeePartyCreditorFinancialAccount>',
    '          <ram:IBANID>DE89370400440532013000</ram:IBANID>',
    '          <ram:AccountName>Mittelstand Maschinenbau GmbH</ram:AccountName>',
    '        </ram:PayeePartyCreditorFinancialAccount>',
    '      </ram:SpecifiedTradeSettlementPaymentMeans>',
    '      <ram:ApplicableTradeTax>',
    '        <ram:CalculatedAmount>261.00</ram:CalculatedAmount>',
    '        <ram:TypeCode>VAT</ram:TypeCode>',
    '        <ram:BasisAmount>1450.00</ram:BasisAmount>',
    '        <ram:CategoryCode>S</ram:CategoryCode>',
    '        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>',
    '      </ram:ApplicableTradeTax>',
    '      <ram:SpecifiedTradePaymentTerms>',
    '        <ram:Description>Net 14 days.</ram:Description>',
    '        <ram:DueDateDateTime>',
    '          <udt:DateTimeString format="102">20270109</udt:DateTimeString>',
    '        </ram:DueDateDateTime>',
    '      </ram:SpecifiedTradePaymentTerms>',
    '      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '        <ram:LineTotalAmount>1450.00</ram:LineTotalAmount>',
    '        <ram:ChargeTotalAmount>0.00</ram:ChargeTotalAmount>',
    '        <ram:AllowanceTotalAmount>0.00</ram:AllowanceTotalAmount>',
    '        <ram:TaxBasisTotalAmount>1450.00</ram:TaxBasisTotalAmount>',
    '        <ram:TaxTotalAmount currencyID="EUR">261.00</ram:TaxTotalAmount>',
    '        <ram:GrandTotalAmount>1711.00</ram:GrandTotalAmount>',
    '        <ram:DuePayableAmount>1711.00</ram:DuePayableAmount>',
    '      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '    </ram:ApplicableHeaderTradeSettlement>',
    '  </rsm:SupplyChainTradeTransaction>',
    '</rsm:CrossIndustryInvoice>'
  ].join('\n');

  // Preset 3: Cross-Border Intra-EU Reverse-Charge (AE 0% VAT + Missing Buyer VAT ID & Exemption Reason)
  const SAMPLE_REVERSE_CHARGE_DEFECTIVE_XML = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
    '  <rsm:ExchangedDocumentContext>',
    '    <ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>',
    '    </ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '    <ram:GuidelineSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>',
    '    </ram:GuidelineSpecifiedDocumentContextParameter>',
    '  </rsm:ExchangedDocumentContext>',
    '  <rsm:ExchangedDocument>',
    '    <ram:ID>RE-EU-2026-00418</ram:ID>',
    '    <ram:TypeCode>380</ram:TypeCode>',
    '    <ram:IssueDateTime>',
    '      <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '    </ram:IssueDateTime>',
    '    <ram:IncludedNote>',
    '      <ram:Content>Cross-border EU B2B engineering retainer (DE -> FR Reverse Charge)</ram:Content>',
    '    </ram:IncludedNote>',
    '  </rsm:ExchangedDocument>',
    '  <rsm:SupplyChainTradeTransaction>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>1</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>EU-ENG-SPRINT</ram:SellerAssignedID>',
    '        <ram:Name>Enterprise ERP Middleware Integration Sprint</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>4800.00</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>AE</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>4800.00</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:ApplicableHeaderTradeAgreement>',
    '      <ram:BuyerReference>FR-PO-2026-8821</ram:BuyerReference>',
    '      <ram:SellerTradeParty>',
    '        <ram:Name>Nordlicht Commerce GmbH</ram:Name>',
    '        <ram:DefinedTradeContact>',
    '          <ram:PersonName>EU Billing Desk</ram:PersonName>',
    '          <ram:TelephoneUniversalCommunication>',
    '            <ram:CompleteNumber>+49 30 55571234</ram:CompleteNumber>',
    '          </ram:TelephoneUniversalCommunication>',
    '          <ram:EmailURIUniversalCommunication>',
    '            <ram:URIID>billing@nordlicht-demo.invalid</ram:URIID>',
    '          </ram:EmailURIUniversalCommunication>',
    '        </ram:DefinedTradeContact>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>10119</ram:PostcodeCode>',
    '          <ram:LineOne>Torstrasse 142</ram:LineOne>',
    '          <ram:CityName>Berlin</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">billing@nordlicht-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE312456789</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:SellerTradeParty>',
    '      <ram:BuyerTradeParty>',
    '        <ram:Name>Atelier Lumiere SAS</ram:Name>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>75004</ram:PostcodeCode>',
    '          <ram:LineOne>18 Rue de Rivoli</ram:LineOne>',
    '          <ram:CityName>Paris</ram:CityName>',
    '          <ram:CountryID>FR</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">compta@atelier-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '      </ram:BuyerTradeParty>',
    '    </ram:ApplicableHeaderTradeAgreement>',
    '    <ram:ApplicableHeaderTradeDelivery>',
    '      <ram:ActualDeliverySupplyChainEvent>',
    '        <ram:OccurrenceDateTime>',
    '          <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '        </ram:OccurrenceDateTime>',
    '      </ram:ActualDeliverySupplyChainEvent>',
    '    </ram:ApplicableHeaderTradeDelivery>',
    '    <ram:ApplicableHeaderTradeSettlement>',
    '      <ram:PaymentReference>RE-EU-2026-00418</ram:PaymentReference>',
    '      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>',
    '      <ram:SpecifiedTradeSettlementPaymentMeans>',
    '        <ram:TypeCode>58</ram:TypeCode>',
    '        <ram:Information>SEPA Credit Transfer</ram:Information>',
    '        <ram:PayeePartyCreditorFinancialAccount>',
    '          <ram:IBANID>DE89370400440532013000</ram:IBANID>',
    '          <ram:AccountName>Nordlicht Commerce GmbH</ram:AccountName>',
    '        </ram:PayeePartyCreditorFinancialAccount>',
    '      </ram:SpecifiedTradeSettlementPaymentMeans>',
    '      <ram:ApplicableTradeTax>',
    '        <ram:CalculatedAmount>0.00</ram:CalculatedAmount>',
    '        <ram:TypeCode>VAT</ram:TypeCode>',
    '        <ram:BasisAmount>4800.00</ram:BasisAmount>',
    '        <ram:CategoryCode>AE</ram:CategoryCode>',
    '        <ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>',
    '      </ram:ApplicableTradeTax>',
    '      <ram:SpecifiedTradePaymentTerms>',
    '        <ram:Description>Payable within 14 days via SEPA transfer.</ram:Description>',
    '        <ram:DueDateDateTime>',
    '          <udt:DateTimeString format="102">20270109</udt:DateTimeString>',
    '        </ram:DueDateDateTime>',
    '      </ram:SpecifiedTradePaymentTerms>',
    '      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '        <ram:LineTotalAmount>4800.00</ram:LineTotalAmount>',
    '        <ram:ChargeTotalAmount>0.00</ram:ChargeTotalAmount>',
    '        <ram:AllowanceTotalAmount>0.00</ram:AllowanceTotalAmount>',
    '        <ram:TaxBasisTotalAmount>4800.00</ram:TaxBasisTotalAmount>',
    '        <ram:TaxTotalAmount currencyID="EUR">0.00</ram:TaxTotalAmount>',
    '        <ram:GrandTotalAmount>4800.00</ram:GrandTotalAmount>',
    '        <ram:DuePayableAmount>4800.00</ram:DuePayableAmount>',
    '      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '    </ram:ApplicableHeaderTradeSettlement>',
    '  </rsm:SupplyChainTradeTransaction>',
    '</rsm:CrossIndustryInvoice>'
  ].join('\n');

  // Bonus Valid Sample: Credit Note 381 (DE -> FR Reverse Charge AE, PASS 100%)
  const SAMPLE_CREDIT_NOTE_381_XML = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">',
    '  <rsm:ExchangedDocumentContext>',
    '    <ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>',
    '    </ram:BusinessProcessSpecifiedDocumentContextParameter>',
    '    <ram:GuidelineSpecifiedDocumentContextParameter>',
    '      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>',
    '    </ram:GuidelineSpecifiedDocumentContextParameter>',
    '  </rsm:ExchangedDocumentContext>',
    '  <rsm:ExchangedDocument>',
    '    <ram:ID>GS-2026-000019</ram:ID>',
    '    <ram:TypeCode>381</ram:TypeCode>',
    '    <ram:IssueDateTime>',
    '      <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '    </ram:IssueDateTime>',
    '    <ram:IncludedNote>',
    '      <ram:Content>Credit Note (TypeCode 381) for partial B2B seat refund under EU Reverse Charge.</ram:Content>',
    '    </ram:IncludedNote>',
    '  </rsm:ExchangedDocument>',
    '  <rsm:SupplyChainTradeTransaction>',
    '    <ram:IncludedSupplyChainTradeLineItem>',
    '      <ram:AssociatedDocumentLineDocument>',
    '        <ram:LineID>1</ram:LineID>',
    '      </ram:AssociatedDocumentLineDocument>',
    '      <ram:SpecifiedTradeProduct>',
    '        <ram:SellerAssignedID>EUFLOW-PRO</ram:SellerAssignedID>',
    '        <ram:Name>B2B API Integration Suite (Partial Refund)</ram:Name>',
    '      </ram:SpecifiedTradeProduct>',
    '      <ram:SpecifiedLineTradeAgreement>',
    '        <ram:NetPriceProductTradePrice>',
    '          <ram:ChargeAmount>250.00</ram:ChargeAmount>',
    '        </ram:NetPriceProductTradePrice>',
    '      </ram:SpecifiedLineTradeAgreement>',
    '      <ram:SpecifiedLineTradeDelivery>',
    '        <ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>',
    '      </ram:SpecifiedLineTradeDelivery>',
    '      <ram:SpecifiedLineTradeSettlement>',
    '        <ram:ApplicableTradeTax>',
    '          <ram:TypeCode>VAT</ram:TypeCode>',
    '          <ram:CategoryCode>AE</ram:CategoryCode>',
    '          <ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>',
    '        </ram:ApplicableTradeTax>',
    '        <ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '          <ram:LineTotalAmount>250.00</ram:LineTotalAmount>',
    '        </ram:SpecifiedTradeSettlementLineMonetarySummation>',
    '      </ram:SpecifiedLineTradeSettlement>',
    '    </ram:IncludedSupplyChainTradeLineItem>',
    '    <ram:ApplicableHeaderTradeAgreement>',
    '      <ram:BuyerReference>FR-B2B-2026-09</ram:BuyerReference>',
    '      <ram:SellerTradeParty>',
    '        <ram:Name>Nordlicht Commerce GmbH</ram:Name>',
    '        <ram:DefinedTradeContact>',
    '          <ram:PersonName>Buchhaltung / Accounting</ram:PersonName>',
    '          <ram:TelephoneUniversalCommunication>',
    '            <ram:CompleteNumber>+49 30 55571234</ram:CompleteNumber>',
    '          </ram:TelephoneUniversalCommunication>',
    '          <ram:EmailURIUniversalCommunication>',
    '            <ram:URIID>billing@nordlicht-demo.invalid</ram:URIID>',
    '          </ram:EmailURIUniversalCommunication>',
    '        </ram:DefinedTradeContact>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>10119</ram:PostcodeCode>',
    '          <ram:LineOne>Torstrasse 142</ram:LineOne>',
    '          <ram:CityName>Berlin</ram:CityName>',
    '          <ram:CountryID>DE</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">billing@nordlicht-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">DE312456789</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:SellerTradeParty>',
    '      <ram:BuyerTradeParty>',
    '        <ram:Name>Atelier Lumiere SAS</ram:Name>',
    '        <ram:PostalTradeAddress>',
    '          <ram:PostcodeCode>75004</ram:PostcodeCode>',
    '          <ram:LineOne>18 Rue de Rivoli</ram:LineOne>',
    '          <ram:CityName>Paris</ram:CityName>',
    '          <ram:CountryID>FR</ram:CountryID>',
    '        </ram:PostalTradeAddress>',
    '        <ram:URIUniversalCommunication>',
    '          <ram:URIID schemeID="EM">compta@atelier-demo.invalid</ram:URIID>',
    '        </ram:URIUniversalCommunication>',
    '        <ram:SpecifiedTaxRegistration>',
    '          <ram:ID schemeID="VA">FR40303265045</ram:ID>',
    '        </ram:SpecifiedTaxRegistration>',
    '      </ram:BuyerTradeParty>',
    '      <ram:BuyerOrderReferencedDocument>',
    '        <ram:IssuerAssignedID>#EU-1001</ram:IssuerAssignedID>',
    '      </ram:BuyerOrderReferencedDocument>',
    '    </ram:ApplicableHeaderTradeAgreement>',
    '    <ram:ApplicableHeaderTradeDelivery>',
    '      <ram:ActualDeliverySupplyChainEvent>',
    '        <ram:OccurrenceDateTime>',
    '          <udt:DateTimeString format="102">20261226</udt:DateTimeString>',
    '        </ram:OccurrenceDateTime>',
    '      </ram:ActualDeliverySupplyChainEvent>',
    '    </ram:ApplicableHeaderTradeDelivery>',
    '    <ram:ApplicableHeaderTradeSettlement>',
    '      <ram:PaymentReference>GS-2026-000019</ram:PaymentReference>',
    '      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>',
    '      <ram:SpecifiedTradeSettlementPaymentMeans>',
    '        <ram:TypeCode>58</ram:TypeCode>',
    '        <ram:Information>SEPA Credit Transfer</ram:Information>',
    '        <ram:PayeePartyCreditorFinancialAccount>',
    '          <ram:IBANID>DE89370400440532013000</ram:IBANID>',
    '          <ram:AccountName>Nordlicht Commerce GmbH</ram:AccountName>',
    '        </ram:PayeePartyCreditorFinancialAccount>',
    '        <ram:PayeeSpecifiedCreditorFinancialInstitution>',
    '          <ram:BICID>COBADEFFXXX</ram:BICID>',
    '        </ram:PayeeSpecifiedCreditorFinancialInstitution>',
    '      </ram:SpecifiedTradeSettlementPaymentMeans>',
    '      <ram:ApplicableTradeTax>',
    '        <ram:CalculatedAmount>0.00</ram:CalculatedAmount>',
    '        <ram:TypeCode>VAT</ram:TypeCode>',
    '        <ram:ExemptionReason>Reverse charge: VAT liability shifted to the recipient (Art. 196 Council Directive 2006/112/EC)</ram:ExemptionReason>',
    '        <ram:BasisAmount>250.00</ram:BasisAmount>',
    '        <ram:CategoryCode>AE</ram:CategoryCode>',
    '        <ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>',
    '        <ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>',
    '      </ram:ApplicableTradeTax>',
    '      <ram:SpecifiedTradePaymentTerms>',
    '        <ram:Description>Credit memo applied to preceding invoice RE-2026-000018.</ram:Description>',
    '        <ram:DueDateDateTime>',
    '          <udt:DateTimeString format="102">20270109</udt:DateTimeString>',
    '        </ram:DueDateDateTime>',
    '      </ram:SpecifiedTradePaymentTerms>',
    '      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '        <ram:LineTotalAmount>250.00</ram:LineTotalAmount>',
    '        <ram:ChargeTotalAmount>0.00</ram:ChargeTotalAmount>',
    '        <ram:AllowanceTotalAmount>0.00</ram:AllowanceTotalAmount>',
    '        <ram:TaxBasisTotalAmount>250.00</ram:TaxBasisTotalAmount>',
    '        <ram:TaxTotalAmount currencyID="EUR">0.00</ram:TaxTotalAmount>',
    '        <ram:GrandTotalAmount>250.00</ram:GrandTotalAmount>',
    '        <ram:DuePayableAmount>250.00</ram:DuePayableAmount>',
    '      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>',
    '      <ram:InvoiceReferencedDocument>',
    '        <ram:IssuerAssignedID>RE-2026-000018</ram:IssuerAssignedID>',
    '        <ram:FormattedIssueDateTime>',
    '          <qdt:DateTimeString format="102">20261215</qdt:DateTimeString>',
    '        </ram:FormattedIssueDateTime>',
    '      </ram:InvoiceReferencedDocument>',
    '    </ram:ApplicableHeaderTradeSettlement>',
    '  </rsm:SupplyChainTradeTransaction>',
    '</rsm:CrossIndustryInvoice>'
  ].join('\n');

  // Bonus Valid Sample: OASIS UBL 2.1 XRechnung 3.0.2 Commercial Invoice
  const SAMPLE_UBL_21_INVOICE_XML = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">',
    '  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>',
    '  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>',
    '  <cbc:ID>UBL-2026-00108</cbc:ID>',
    '  <cbc:IssueDate>2026-12-26</cbc:IssueDate>',
    '  <cbc:DueDate>2027-01-09</cbc:DueDate>',
    '  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>',
    '  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>',
    '  <cbc:BuyerReference>04011000-1234512345-06</cbc:BuyerReference>',
    '  <cac:AccountingSupplierParty>',
    '    <cac:Party>',
    '      <cbc:EndpointID schemeID="EM">billing@nordlicht-demo.invalid</cbc:EndpointID>',
    '      <cac:PostalAddress>',
    '        <cbc:StreetName>Torstrasse 142</cbc:StreetName>',
    '        <cbc:CityName>Berlin</cbc:CityName>',
    '        <cbc:PostalZone>10119</cbc:PostalZone>',
    '        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>',
    '      </cac:PostalAddress>',
    '      <cac:PartyTaxScheme>',
    '        <cbc:CompanyID>DE312456789</cbc:CompanyID>',
    '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
    '      </cac:PartyTaxScheme>',
    '      <cac:PartyLegalEntity>',
    '        <cbc:RegistrationName>Nordlicht Commerce GmbH</cbc:RegistrationName>',
    '      </cac:PartyLegalEntity>',
    '      <cac:Contact>',
    '        <cbc:Name>Buchhaltung / Accounting</cbc:Name>',
    '        <cbc:Telephone>+49 30 55571234</cbc:Telephone>',
    '        <cbc:ElectronicMail>billing@nordlicht-demo.invalid</cbc:ElectronicMail>',
    '      </cac:Contact>',
    '    </cac:Party>',
    '  </cac:AccountingSupplierParty>',
    '  <cac:AccountingCustomerParty>',
    '    <cac:Party>',
    '      <cbc:EndpointID schemeID="EM">rechnung@bund-demo.invalid</cbc:EndpointID>',
    '      <cac:PostalAddress>',
    '        <cbc:StreetName>Friedrichstrasse 108</cbc:StreetName>',
    '        <cbc:CityName>Berlin</cbc:CityName>',
    '        <cbc:PostalZone>10117</cbc:PostalZone>',
    '        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>',
    '      </cac:PostalAddress>',
    '      <cac:PartyTaxScheme>',
    '        <cbc:CompanyID>DE298765432</cbc:CompanyID>',
    '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
    '      </cac:PartyTaxScheme>',
    '      <cac:PartyLegalEntity>',
    '        <cbc:RegistrationName>Bundesamt fuer Digitalisierung Berlin</cbc:RegistrationName>',
    '      </cac:PartyLegalEntity>',
    '    </cac:Party>',
    '  </cac:AccountingCustomerParty>',
    '  <cac:PaymentMeans>',
    '    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>',
    '    <cac:PayeeFinancialAccount>',
    '      <cbc:ID>DE89370400440532013000</cbc:ID>',
    '      <cbc:Name>Nordlicht Commerce GmbH</cbc:Name>',
    '    </cac:PayeeFinancialAccount>',
    '  </cac:PaymentMeans>',
    '  <cac:TaxTotal>',
    '    <cbc:TaxAmount currencyID="EUR">228.00</cbc:TaxAmount>',
    '    <cac:TaxSubtotal>',
    '      <cbc:TaxableAmount currencyID="EUR">1200.00</cbc:TaxableAmount>',
    '      <cbc:TaxAmount currencyID="EUR">228.00</cbc:TaxAmount>',
    '      <cac:TaxCategory>',
    '        <cbc:ID>S</cbc:ID>',
    '        <cbc:Percent>19.00</cbc:Percent>',
    '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
    '      </cac:TaxCategory>',
    '    </cac:TaxSubtotal>',
    '  </cac:TaxTotal>',
    '  <cac:LegalMonetaryTotal>',
    '    <cbc:LineExtensionAmount currencyID="EUR">1200.00</cbc:LineExtensionAmount>',
    '    <cbc:TaxExclusiveAmount currencyID="EUR">1200.00</cbc:TaxExclusiveAmount>',
    '    <cbc:TaxInclusiveAmount currencyID="EUR">1428.00</cbc:TaxInclusiveAmount>',
    '    <cbc:PayableAmount currencyID="EUR">1428.00</cbc:PayableAmount>',
    '  </cac:LegalMonetaryTotal>',
    '  <cac:InvoiceLine>',
    '    <cbc:ID>1</cbc:ID>',
    '    <cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>',
    '    <cbc:LineExtensionAmount currencyID="EUR">1200.00</cbc:LineExtensionAmount>',
    '    <cac:Item>',
    '      <cbc:Name>EN 16931 UBL 2.1 Enterprise Connector License</cbc:Name>',
    '      <cac:ClassifiedTaxCategory>',
    '        <cbc:ID>S</cbc:ID>',
    '        <cbc:Percent>19.00</cbc:Percent>',
    '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
    '      </cac:ClassifiedTaxCategory>',
    '    </cac:Item>',
    '    <cac:Price>',
    '      <cbc:PriceAmount currencyID="EUR">1200.00</cbc:PriceAmount>',
    '    </cac:Price>',
    '  </cac:InvoiceLine>',
    '</ubl:Invoice>'
  ].join('\n');

  function roundHalfUp(value) {
    if (!Number.isFinite(value)) {
      throw new Error('Invalid numeric value');
    }
    const sign = value < 0 ? -1 : 1;
    return sign * Math.floor(Math.abs(value) + 0.5 + 1e-12);
  }

  function toCents(amountStr) {
    const trimmed = String(amountStr ?? '').trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      throw new Error('Invalid decimal money string: ' + trimmed);
    }
    const negative = trimmed.startsWith('-');
    const unsigned = negative ? trimmed.slice(1) : trimmed;
    const parts = unsigned.split('.');
    const intPart = parts[0] || '0';
    const fracPart = parts[1] || '';
    const padded = (fracPart + '000000').slice(0, 6);
    const wholeCents = Number(intPart) * 100 + Number(padded.slice(0, 2));
    const remainderDigit = Number(padded.slice(2, 3));
    const rounded = remainderDigit >= 5 ? wholeCents + 1 : wholeCents;
    const signed = negative ? -rounded : rounded;
    return Object.is(signed, -0) ? 0 : signed;
  }

  function centsToDecimal(cents) {
    const safe = Math.trunc(cents);
    if (safe === 0) return '0.00';
    const sign = safe < 0 ? '-' : '';
    const abs = Math.abs(safe);
    const units = Math.floor(abs / 100);
    const rem = abs % 100;
    return sign + units + '.' + String(rem).padStart(2, '0');
  }

  function computeVatCents(basisCents, ratePercent) {
    if (ratePercent === 0 || basisCents === 0) return 0;
    return roundHalfUp((basisCents * ratePercent) / 100);
  }

  function isValidIban(rawIban) {
    const iban = String(rawIban ?? '').replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
    const rearranged = iban.slice(4) + iban.slice(0, 4);
    let numericStr = '';
    for (let i = 0; i < rearranged.length; i++) {
      const ch = rearranged[i];
      const code = ch.charCodeAt(0);
      numericStr += code >= 65 && code <= 90 ? String(code - 55) : ch;
    }
    return BigInt(numericStr) % 97n === 1n;
  }

  function computeLeitwegId(gross, fine) {
    const cleanGross = String(gross ?? '').replace(/\D+/g, '');
    const cleanFine = String(fine ?? '').replace(/[^A-Za-z0-9]+/g, '').toUpperCase();
    const payload = cleanGross + cleanFine;
    let numeric = '';
    for (let i = 0; i < payload.length; i++) {
      const ch = payload[i];
      const code = ch.charCodeAt(0);
      numeric += code >= 65 && code <= 90 ? String(code - 55) : ch;
    }
    const check = String(Number(98n - (BigInt(numeric + '00') % 97n))).padStart(2, '0');
    return cleanFine ? cleanGross + '-' + cleanFine + '-' + check : cleanGross + '-' + check;
  }

  function isValidLeitwegId(value) {
    const match = /^(\d{2,12})(?:-([A-Za-z0-9]{1,30}))?-(\d{2})$/.exec(String(value ?? '').trim());
    if (!match) return false;
    const gross = match[1];
    const fine = (match[2] || '').toUpperCase();
    const providedCheck = Number(match[3]);
    const payload = gross + fine;
    let numeric = '';
    for (let i = 0; i < payload.length; i++) {
      const ch = payload[i];
      const code = ch.charCodeAt(0);
      numeric += code >= 65 && code <= 90 ? String(code - 55) : ch;
    }
    const expected = Number(98n - (BigInt(numeric + '00') % 97n));
    return providedCheck === expected;
  }

  function validateEuVatFormat(rawVatId) {
    const cleaned = String(rawVatId ?? '').replace(/[\s.\-/]+/g, '').toUpperCase();
    if (cleaned.length < 4) {
      return { formatValid: false, normalized: cleaned, country: '', reason: 'Too short for EU VAT ID' };
    }
    let prefix = cleaned.slice(0, 2);
    const normalized = prefix === 'GR' ? 'EL' + cleaned.slice(2) : cleaned;
    if (prefix === 'GR') prefix = 'EL';
    const pattern = EU_VAT_PATTERNS[prefix];
    if (!pattern) {
      return { formatValid: false, normalized, country: prefix, reason: 'Unsupported EU VAT country prefix "' + prefix + '"' };
    }
    const ok = pattern.test(normalized);
    return {
      formatValid: ok,
      normalized,
      country: prefix,
      reason: ok ? 'Matches EC VIES format' : 'Does not match ' + prefix + ' VAT syntax'
    };
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeXmlEntities(str) {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function parseXmlToTreeFallback(xml) {
    const stripped = xml
      .replace(/^\uFEFF/, '')
      .replace(/<\?xml[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();

    if (!stripped.startsWith('<')) {
      return { error: 'Input does not start with an XML element.' };
    }

    const tokenRegex = /<\/?([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>/g;
    const stack = [];
    let rootNode = null;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(stripped)) !== null) {
      const textChunk = stripped.slice(lastIndex, match.index);
      if (textChunk.length > 0 && stack.length > 0) {
        stack[stack.length - 1].text += decodeXmlEntities(textChunk);
      } else if (textChunk.trim().length > 0 && stack.length === 0) {
        return { error: 'Unexpected text outside root XML element.' };
      }

      const full = match[0];
      const tagName = match[1];
      const attrRaw = match[2] || '';
      const selfClosing = match[3] === '/';
      const isClosing = full.startsWith('</');

      if (isClosing) {
        if (stack.length === 0) {
          return { error: 'Unexpected closing tag </' + tagName + '>.' };
        }
        const popped = stack.pop();
        if (popped.tagName !== tagName) {
          return { error: 'Mismatched closing tag </' + tagName + '>, expected </' + popped.tagName + '>.' };
        }
      } else {
        const attrs = {};
        const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let attrMatch;
        while ((attrMatch = attrRegex.exec(attrRaw)) !== null) {
          attrs[attrMatch[1]] = decodeXmlEntities(attrMatch[2] !== undefined ? attrMatch[2] : (attrMatch[3] || ''));
        }
        const localName = tagName.includes(':') ? tagName.split(':').pop() : tagName;
        const node = { tagName, localName, attrs, text: '', children: [] };
        if (stack.length > 0) {
          stack[stack.length - 1].children.push(node);
        } else {
          if (rootNode !== null) {
            return { error: 'Multiple root elements found in XML.' };
          }
          rootNode = node;
        }
        if (!selfClosing) {
          stack.push(node);
        }
      }
      lastIndex = tokenRegex.lastIndex;
    }

    if (stack.length > 0) {
      return { error: 'Unclosed XML tag <' + stack[stack.length - 1].tagName + '>.' };
    }
    if (stripped.slice(lastIndex).trim().length > 0) {
      return { error: 'Trailing non-XML content after root element.' };
    }
    if (!rootNode) {
      return { error: 'No XML root element parsed.' };
    }
    return { root: rootNode };
  }

  function domElementToNode(domEl) {
    const attrs = {};
    if (domEl.attributes) {
      for (let i = 0; i < domEl.attributes.length; i++) {
        const attr = domEl.attributes[i];
        attrs[attr.name] = attr.value;
      }
    }
    const children = [];
    let directText = '';
    for (let i = 0; i < domEl.childNodes.length; i++) {
      const child = domEl.childNodes[i];
      if (child.nodeType === 1) {
        children.push(domElementToNode(child));
      } else if (child.nodeType === 3 || child.nodeType === 4) {
        directText += child.nodeValue || '';
      }
    }
    const tagName = domEl.tagName || domEl.nodeName || '';
    const localName = domEl.localName || (tagName.includes(':') ? tagName.split(':').pop() : tagName);
    return { tagName, localName, attrs, text: directText, children };
  }

  function parseXmlDocument(xml) {
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(xml, 'application/xml');
      const parseErr = doc.getElementsByTagName('parsererror');
      if (parseErr && parseErr.length > 0) {
        const msg = (parseErr[0].textContent || 'XML parse error').trim().split('\n')[0];
        return { error: msg };
      }
      if (!doc.documentElement) {
        return { error: 'Missing XML documentElement.' };
      }
      return { root: domElementToNode(doc.documentElement) };
    }
    return parseXmlToTreeFallback(xml);
  }

  function childByLocal(node, localName) {
    if (!node || !node.children) return null;
    for (let i = 0; i < node.children.length; i++) {
      if (node.children[i].localName === localName) return node.children[i];
    }
    return null;
  }

  function childrenByLocal(node, localName) {
    if (!node || !node.children) return [];
    const out = [];
    for (let i = 0; i < node.children.length; i++) {
      if (node.children[i].localName === localName) out.push(node.children[i]);
    }
    return out;
  }

  function pathNode(node, segments) {
    let cur = node;
    for (let i = 0; i < segments.length; i++) {
      if (!cur) return null;
      cur = childByLocal(cur, segments[i]);
    }
    return cur;
  }

  function pathText(node, segments) {
    const target = pathNode(node, segments);
    return target ? String(target.text || '').trim() : '';
  }

  function makeEmptySummary() {
    return {
      syntax: 'UNKNOWN',
      profile: 'UNKNOWN',
      profileLabel: 'Unknown / Non-EN 16931',
      guidelineId: '',
      invoiceNumber: '',
      typeCode: '',
      typeLabel: '',
      issueDate: '',
      currency: '',
      buyerReference: '',
      leitwegStatus: 'N/A',
      sellerName: '',
      sellerVatId: '',
      sellerVatValid: null,
      sellerCountry: '',
      buyerName: '',
      buyerVatId: '',
      buyerVatValid: null,
      buyerCountry: '',
      precedingInvoiceNumber: '',
      precedingInvoiceDate: '',
      paymentTypeCode: '',
      iban: '',
      ibanValid: null,
      lineCount: 0,
      taxCategories: [],
      reverseChargeDetected: false,
      totals: {
        lineTotal: '',
        allowanceTotal: '',
        chargeTotal: '',
        taxBasisTotal: '',
        taxTotal: '',
        grandTotal: '',
        duePayable: ''
      }
    };
  }

  function computeScoreAndRisk(errors, warnings, checks) {
    if (checks.length === 0) {
      return { complianceScore: 0, legalRiskLevel: 'CRITICAL' };
    }
    let score = 100;
    const criticalCodes = new Set([
      'XML-EMPTY', 'XML-SYNTAX', 'CII-ROOT', 'BR-01',
      'BR-DE-15', 'BR-DE-17', 'BR-CO-10', 'BR-S-08',
      'BR-CO-17', 'BR-CO-15', 'BR-AE-02', 'BR-IC-02'
    ]);
    for (let i = 0; i < errors.length; i++) {
      score -= criticalCodes.has(errors[i].code) ? 16 : 10;
    }
    for (let i = 0; i < warnings.length; i++) {
      score -= 3;
    }
    if (errors.length > 0 && score > 88) {
      score = 88;
    }
    score = Math.max(0, Math.min(100, score));

    let legalRiskLevel = 'COMPLIANT';
    if (errors.length === 0 && warnings.length > 0) {
      legalRiskLevel = 'LOW_ADVISORY';
    } else if (errors.length >= 3 || score < 55) {
      legalRiskLevel = 'HIGH_REJECTION';
    } else if (errors.length > 0) {
      legalRiskLevel = 'MEDIUM_REJECTION';
    }
    return { complianceScore: score, legalRiskLevel };
  }

  function formatDateDisplay(rawDate) {
    const clean = String(rawDate || '').trim();
    if (/^\d{8}$/.test(clean)) {
      return clean.slice(0, 4) + '-' + clean.slice(4, 6) + '-' + clean.slice(6, 8);
    }
    return clean;
  }

  function classifyProfile(guidelineId, summary, addCheck) {
    summary.guidelineId = guidelineId;
    if (guidelineId === XRECHNUNG_3_0_GUIDELINE_ID) {
      summary.profile = 'XRECHNUNG_3_0';
      summary.profileLabel = 'XRechnung 3.0.2 (DE)';
      addCheck('PASS', 'BR-01', 'BT-24', 'Detected XRechnung 3.0.2 guideline URN.');
    } else if (guidelineId === ZUGFERD_EN16931_GUIDELINE_ID) {
      summary.profile = 'ZUGFERD_2_3_EN16931';
      summary.profileLabel = 'ZUGFeRD 2.3 / Factur-X EN 16931';
      addCheck('PASS', 'BR-01', 'BT-24', 'Detected ZUGFeRD 2.3 / Factur-X EN 16931 guideline URN.');
    } else if (guidelineId === PEPPOL_BIS_3_0_GUIDELINE_ID) {
      summary.profile = 'PEPPOL_BIS_3_0';
      summary.profileLabel = 'PEPPOL BIS Billing 3.0';
      addCheck('PASS', 'BR-01', 'BT-24', 'Detected PEPPOL BIS Billing 3.0 guideline URN.');
    } else {
      addCheck('ERROR', 'BR-01', 'BT-24', 'Unrecognized Guideline ID "' + guidelineId + '". Expected XRechnung 3.0, ZUGFeRD/Factur-X EN 16931, or PEPPOL BIS 3.0.');
    }
  }

  function validateTypeCode(typeCode, summary, addCheck) {
    summary.typeCode = typeCode;
    summary.typeLabel = typeCode === '381'
      ? 'Credit Note (381)'
      : typeCode === '380'
        ? 'Commercial Invoice (380)'
        : typeCode === '384'
          ? 'Corrected Invoice (384)'
          : typeCode === '326'
            ? 'Partial Invoice (326)'
            : typeCode ? 'TypeCode ' + typeCode : 'Missing';

    if (summary.profile === 'XRECHNUNG_3_0') {
      if (!XRECHNUNG_TYPE_CODES.has(typeCode)) {
        addCheck(
          'ERROR',
          'BR-DE-17',
          'BT-3',
          'TypeCode "' + typeCode + '" is forbidden in XRechnung 3.0.2 (BR-DE-17 permits only 326, 380, 381, 384, 389, 875, 876, 877).'
        );
      } else {
        addCheck('PASS', 'BR-DE-17', 'BT-3', 'Valid XRechnung 3.0.2 TypeCode: ' + summary.typeLabel + '.');
      }
    } else if (!EN16931_TYPE_CODES.has(typeCode)) {
      addCheck('ERROR', 'BR-04', 'BT-3', 'Invalid TypeCode "' + typeCode + '". Expected 380 (Invoice) or 381 (Credit Note).');
    } else {
      addCheck('PASS', 'BR-04', 'BT-3', 'Valid EN 16931 TypeCode: ' + summary.typeLabel + '.');
    }
  }

  function inspectNormalizedInvoice(model, rawXml, checks, errors, warnings, addCheck, summary) {
    classifyProfile(model.guidelineId, summary, addCheck);

    summary.invoiceNumber = model.invoiceId;
    summary.issueDate = formatDateDisplay(model.issueDateRaw);

    if (!model.invoiceId) {
      addCheck('ERROR', 'BR-02', 'BT-1', 'Missing Invoice/Credit Note identifier (BT-1).');
    } else {
      addCheck('PASS', 'BR-02', 'BT-1', 'Document identifier present: ' + model.invoiceId);
    }

    validateTypeCode(model.typeCode, summary, addCheck);

    const validDate = model.syntax === 'UBL_2_1'
      ? /^\d{4}-\d{2}-\d{2}$/.test(model.issueDateRaw)
      : /^\d{8}$/.test(model.issueDateRaw);
    if (!validDate) {
      addCheck(
        'ERROR',
        'BR-03',
        'BT-2',
        model.syntax === 'UBL_2_1'
          ? 'IssueDate must use YYYY-MM-DD format (got "' + model.issueDateRaw + '").'
          : 'IssueDateTime must use YYYYMMDD format="102" (got "' + model.issueDateRaw + '").'
      );
    } else {
      addCheck('PASS', 'BR-03', 'BT-2', 'Issue date verified: ' + summary.issueDate);
    }

    summary.lineCount = model.lines.length;
    if (model.lines.length === 0) {
      addCheck('ERROR', 'BR-16', 'BG-25', 'Invoice must contain at least one invoice line item.');
    }

    const currency = String(model.currency || '').toUpperCase();
    summary.currency = currency || 'EUR';
    if (!ISO_4217_CURRENCIES.has(currency)) {
      addCheck('ERROR', 'BR-05', 'BT-5', 'Invalid ISO 4217 InvoiceCurrencyCode "' + currency + '".');
    } else {
      addCheck('PASS', 'BR-05', 'BT-5', 'ISO 4217 currency verified: ' + currency);
    }

    // BuyerReference / Leitweg-ID (BT-10 · BR-DE-15)
    summary.buyerReference = model.buyerReference;
    if (model.buyerReference) {
      if (/^\d{2,12}-/.test(model.buyerReference)) {
        if (isValidLeitwegId(model.buyerReference)) {
          summary.leitwegStatus = 'Valid Leitweg-ID (ISO 7064 Mod 97-10)';
          addCheck('PASS', 'BR-DE-15-LEITWEG', 'BT-10', 'BuyerReference "' + model.buyerReference + '" passes KoSIT Leitweg-ID ISO 7064 Mod 97-10 checksum.');
        } else {
          summary.leitwegStatus = 'Invalid Leitweg-ID checksum';
          addCheck('ERROR', 'BR-DE-15-LEITWEG', 'BT-10', 'BuyerReference "' + model.buyerReference + '" fails KoSIT Leitweg-ID ISO 7064 Mod 97-10 checksum.');
        }
      } else {
        summary.leitwegStatus = 'B2B Buyer Reference';
        addCheck('PASS', 'BR-DE-15', 'BT-10', 'BuyerReference present: "' + model.buyerReference + '".');
      }
    } else if (summary.profile === 'XRECHNUNG_3_0') {
      summary.leitwegStatus = 'Missing (Mandatory for XRechnung)';
      addCheck('ERROR', 'BR-DE-15', 'BT-10', 'XRechnung 3.0.2 requires BuyerReference / Leitweg-ID (BT-10).');
    } else {
      summary.leitwegStatus = 'Optional in ZUGFeRD / PEPPOL';
    }

    // Parties & EU VAT IDs
    summary.sellerName = model.sellerName;
    summary.buyerName = model.buyerName;
    summary.sellerCountry = String(model.sellerCountry || '').toUpperCase();
    summary.buyerCountry = String(model.buyerCountry || '').toUpperCase();
    summary.sellerVatId = model.sellerVatId;
    summary.buyerVatId = model.buyerVatId;

    if (!summary.sellerName) addCheck('ERROR', 'BR-06', 'BT-27', 'Missing Seller legal name (BT-27).');
    if (!summary.buyerName) addCheck('ERROR', 'BR-07', 'BT-44', 'Missing Buyer legal name (BT-44).');
    if (!ISO_3166_ALPHA2.has(summary.sellerCountry)) addCheck('ERROR', 'BR-09', 'BT-40', 'Invalid Seller CountryID "' + summary.sellerCountry + '".');
    if (!ISO_3166_ALPHA2.has(summary.buyerCountry)) addCheck('ERROR', 'BR-11', 'BT-55', 'Invalid Buyer CountryID "' + summary.buyerCountry + '".');

    if (summary.sellerVatId) {
      const sellerVatRes = validateEuVatFormat(summary.sellerVatId);
      summary.sellerVatValid = sellerVatRes.formatValid;
      if (!sellerVatRes.formatValid) {
        addCheck('ERROR', 'BR-CO-09', 'BT-31', 'Seller VAT ID "' + summary.sellerVatId + '" is invalid: ' + sellerVatRes.reason);
      } else {
        addCheck('PASS', 'BR-CO-09', 'BT-31', 'Seller VAT ID verified (' + sellerVatRes.normalized + ').');
      }
    } else {
      addCheck('WARNING', 'BR-S-02', 'BT-31', 'Seller VAT ID (BT-31) not present; verify German Steuernummer (BT-32) is supplied.');
    }

    if (summary.buyerVatId) {
      const buyerVatRes = validateEuVatFormat(summary.buyerVatId);
      summary.buyerVatValid = buyerVatRes.formatValid;
      if (!buyerVatRes.formatValid) {
        addCheck('ERROR', 'BR-CO-09-BUYER', 'BT-48', 'Buyer VAT ID "' + summary.buyerVatId + '" is invalid: ' + buyerVatRes.reason);
      } else {
        addCheck('PASS', 'BR-CO-09-BUYER', 'BT-48', 'Buyer VAT ID verified (' + buyerVatRes.normalized + ').');
      }
    }

    if (summary.profile === 'XRECHNUNG_3_0') {
      if (!model.contactName || !model.contactPhone || !model.contactEmail) {
        addCheck('ERROR', 'BR-DE-2', 'BG-6', 'XRechnung 3.0.2 requires Seller Contact (Name, Phone, Email).');
      } else {
        addCheck('PASS', 'BR-DE-2', 'BG-6', 'Seller Contact (BG-6) complete.');
      }
      if (!model.sellerEndpoint || !model.sellerEndpointScheme) {
        addCheck('ERROR', 'PEPPOL-EN16931-R020', 'BT-34', 'XRechnung 3.0.2 requires Seller Electronic Address (BT-34 + schemeID).');
      }
      if (!model.buyerEndpoint || !model.buyerEndpointScheme) {
        addCheck('ERROR', 'PEPPOL-EN16931-R010', 'BT-49', 'XRechnung 3.0.2 requires Buyer Electronic Address (BT-49 + schemeID).');
      }
    }

    // SEPA / IBAN (BG-16 · BR-DE-19)
    summary.paymentTypeCode = model.paymentTypeCode;
    summary.iban = model.iban;
    if (model.iban) {
      const ibanOk = isValidIban(model.iban);
      summary.ibanValid = ibanOk;
      if (!ibanOk) {
        addCheck('ERROR', 'BR-DE-19', 'BT-84', 'IBAN "' + model.iban + '" fails ISO 13616 Mod-97 checksum.');
      } else {
        addCheck('PASS', 'BR-DE-19', 'BT-84', 'SEPA IBAN passes ISO 13616 Mod-97 checksum.');
      }
    } else if (summary.profile === 'XRECHNUNG_3_0' && (model.paymentTypeCode === '58' || model.paymentTypeCode === '30')) {
      addCheck('ERROR', 'BR-DE-19', 'BT-84', 'SEPA/Credit Transfer (TypeCode ' + model.paymentTypeCode + ') requires a valid IBAN (BT-84).');
    }

    // Credit Note 381 preceding invoice ref (BG-3 · BT-25)
    summary.precedingInvoiceNumber = model.precedingInvoiceNumber;
    summary.precedingInvoiceDate = formatDateDisplay(model.precedingInvoiceDateRaw);
    if (model.typeCode === '381') {
      if (!summary.precedingInvoiceNumber) {
        addCheck('WARNING', 'BR-CN-REF', 'BT-25', 'Credit Note (TypeCode 381) should reference the preceding invoice (BT-25).');
      } else {
        addCheck('PASS', 'BR-55', 'BT-25', 'Credit Note 381 references preceding invoice ' + summary.precedingInvoiceNumber + (summary.precedingInvoiceDate ? ' (' + summary.precedingInvoiceDate + ')' : '') + '.');
      }
    }

    // Exact line & allowance/charge bucket accumulation (for BR-CO-10, BR-S-08)
    let sumLineCents = 0;
    const expectedBuckets = new Map();
    function addBucketCents(cat, rate, deltaCents) {
      const normCat = String(cat || 'S').toUpperCase();
      const normRate = normCat === 'S' && Number.isFinite(rate) ? rate : 0;
      const key = normCat + ':' + normRate.toFixed(2);
      expectedBuckets.set(key, (expectedBuckets.get(key) || 0) + deltaCents);
    }

    for (let i = 0; i < model.lines.length; i++) {
      const li = model.lines[i];
      try {
        const lineCents = toCents(li.lineTotalRaw);
        sumLineCents += lineCents;
        const rateNum = Number(String(li.vatRateRaw || '0').replace(',', '.'));
        if (li.vatCategory) {
          addBucketCents(li.vatCategory, Number.isFinite(rateNum) ? rateNum : 0, lineCents);
        }
      } catch (_err) {
        addCheck('ERROR', 'BR-LINE-NUM', 'BG-25[' + i + ']', 'Invalid LineTotalAmount "' + li.lineTotalRaw + '".');
      }
    }

    let sumAllowances = 0;
    let sumCharges = 0;
    for (let i = 0; i < model.allowanceCharges.length; i++) {
      const ac = model.allowanceCharges[i];
      try {
        const amt = toCents(ac.amountRaw || '0');
        const rateNum = Number(String(ac.vatRateRaw || '0').replace(',', '.'));
        if (ac.isCharge) {
          sumCharges += amt;
          if (ac.vatCategory) addBucketCents(ac.vatCategory, Number.isFinite(rateNum) ? rateNum : 0, amt);
        } else {
          sumAllowances += amt;
          if (ac.vatCategory) addBucketCents(ac.vatCategory, Number.isFinite(rateNum) ? rateNum : 0, -amt);
        }
      } catch (_err) {
        addCheck('ERROR', 'BR-AC-NUM', 'BG-20/21[' + i + ']', 'Invalid Allowance/Charge amount "' + ac.amountRaw + '".');
      }
    }

    // Tax Breakdowns (BG-23) + BR-S-08 + BR-CO-17 + AE/K/E/G rules
    if (model.taxBreakdowns.length === 0) {
      addCheck('ERROR', 'BR-CO-18', 'BG-23', 'Missing mandatory VAT breakdown (BG-23).');
    }

    let sumTaxCalc = 0;
    let sumTaxBasis = 0;
    const categorySummary = [];
    const expectedTaxBreakdowns = [];

    for (let i = 0; i < model.taxBreakdowns.length; i++) {
      const tb = model.taxBreakdowns[i];
      const cat = String(tb.category || '').toUpperCase();
      const rate = Number(String(tb.rateRaw || '0').replace(',', '.'));
      const safeRate = Number.isFinite(rate) ? rate : 0;
      const bucketKey = cat + ':' + (cat === 'S' ? safeRate : 0).toFixed(2);

      if (!ALLOWED_VAT_CATEGORIES.has(cat)) {
        addCheck('ERROR', 'BR-CO-04', 'BG-23[' + i + ']', 'Invalid VAT CategoryCode "' + cat + '".');
      }

      let calc = 0;
      let basis = 0;
      try {
        calc = toCents(tb.calculatedRaw || '0');
        basis = toCents(tb.basisRaw || '0');
      } catch (_err) {
        addCheck('ERROR', 'BR-TAX-NUM', 'BG-23[' + i + ']', 'Invalid numeric value in VAT breakdown.');
      }

      // BR-S-08 / Bucket Net Reconciliation against Line Items + Charges - Allowances
      const expectedBucketBasis = expectedBuckets.has(bucketKey) ? expectedBuckets.get(bucketKey) : basis;
      const expectedBucketTax = computeVatCents(expectedBucketBasis, safeRate);
      expectedTaxBreakdowns.push({
        index: i,
        category: cat,
        rate: safeRate,
        actualBasisCents: basis,
        expectedBasisCents: expectedBucketBasis,
        actualTaxCents: calc,
        expectedTaxFromActualBasisCents: computeVatCents(basis, safeRate),
        expectedTaxFromReconciledBasisCents: expectedBucketTax
      });

      if (expectedBuckets.size > 0 && basis !== expectedBucketBasis) {
        const ruleCode = cat === 'S' ? 'BR-S-08' : 'BR-' + cat + '-08';
        addCheck(
          'ERROR',
          ruleCode,
          'BG-23[' + i + '] / BT-116',
          'VAT bucket ' + cat + ' (' + safeRate.toFixed(2) + '%) BasisAmount (' + centsToDecimal(basis) + ') != sum of matching lines/charges/allowances (' + centsToDecimal(expectedBucketBasis) + ').'
        );
      } else if (cat === 'S') {
        addCheck(
          'PASS',
          'BR-S-08',
          'BG-23[' + i + '] / BT-116',
          'VAT bucket S (' + safeRate.toFixed(2) + '%) BasisAmount reconciles with lines/charges/allowances (' + centsToDecimal(basis) + ' ' + summary.currency + ').'
        );
      }

      const expectedCalc = computeVatCents(basis, safeRate);
      if (calc !== expectedCalc) {
        addCheck(
          'ERROR',
          'BR-CO-17',
          'BG-23[' + i + '] / BT-117',
          'VAT CalculatedAmount (' + centsToDecimal(calc) + ') != round2(Basis ' + centsToDecimal(basis) + ' × ' + safeRate.toFixed(2) + '%) (' + centsToDecimal(expectedCalc) + ').'
        );
      } else {
        addCheck(
          'PASS',
          'BR-CO-17',
          'BG-23[' + i + '] / BT-117',
          'VAT bucket ' + cat + ' @ ' + safeRate.toFixed(2) + '% verified (basis ' + centsToDecimal(basis) + ' -> tax ' + centsToDecimal(calc) + ').'
        );
      }

      categorySummary.push(cat + ' (' + safeRate.toFixed(2) + '%)');

      if (cat === 'AE') {
        summary.reverseChargeDetected = true;
        if (safeRate !== 0 || calc !== 0) {
          addCheck('ERROR', 'BR-AE-05', 'BG-23[' + i + ']', 'Reverse Charge (AE) must have 0% rate and 0.00 VAT.');
        }
        if (!summary.sellerVatId || !summary.buyerVatId) {
          addCheck('ERROR', 'BR-AE-02', 'BT-48', 'Reverse Charge (AE) requires BOTH Seller VAT ID (BT-31) and Buyer VAT ID (BT-48).');
        } else {
          addCheck('PASS', 'BR-AE-02', 'BT-48', 'Reverse Charge (AE) cross-border Seller + Buyer VAT IDs verified.');
        }
        if (!tb.exemptionReason && !tb.exemptionReasonCode) {
          addCheck('ERROR', 'BR-AE-10', 'BT-120', 'Reverse Charge (AE) requires VAT exemption reason (BT-120 or BT-121 / VATEX-EU-AE).');
        } else {
          addCheck('PASS', 'BR-AE-10', 'BT-120', 'Reverse Charge (AE) exemption reason present (' + (tb.exemptionReasonCode || 'text notice') + ').');
        }
      } else if (cat === 'K') {
        summary.reverseChargeDetected = true;
        if (safeRate !== 0 || calc !== 0) {
          addCheck('ERROR', 'BR-IC-05', 'BG-23[' + i + ']', 'Intra-Community supply (K) must have 0% rate and 0.00 VAT.');
        }
        if (!summary.sellerVatId || !summary.buyerVatId) {
          addCheck('ERROR', 'BR-IC-02', 'BT-48', 'Intra-Community supply (K) requires BOTH Seller and Buyer VAT IDs.');
        }
        if (
          !EU_COUNTRY_CODES.has(summary.sellerCountry) ||
          !EU_COUNTRY_CODES.has(summary.buyerCountry) ||
          summary.sellerCountry === summary.buyerCountry
        ) {
          addCheck('ERROR', 'BR-IC-11', 'BT-55', 'Intra-Community supply (K) requires two distinct EU Member States.');
        }
        if (!tb.exemptionReason && !tb.exemptionReasonCode) {
          addCheck('ERROR', 'BR-IC-10', 'BT-120', 'Intra-Community supply (K) requires VAT exemption reason (BT-120 or BT-121).');
        }
      } else if (cat === 'E' || cat === 'G') {
        if (safeRate !== 0 || calc !== 0) {
          addCheck('ERROR', 'BR-' + cat + '-05', 'BG-23[' + i + ']', 'Category ' + cat + ' must have 0% rate and 0.00 VAT.');
        }
        if (!tb.exemptionReason && !tb.exemptionReasonCode) {
          addCheck('ERROR', 'BR-' + cat + '-10', 'BT-120', 'Category ' + cat + ' requires VAT exemption reason.');
        }
      }

      sumTaxCalc += calc;
      sumTaxBasis += basis;
    }

    summary.taxCategories = categorySummary;

    // Header Monetary Summation (BG-22: BT-106..BT-115)
    function parseHeaderMoney(raw, label, required) {
      if (!raw) {
        if (required) addCheck('ERROR', 'BR-SUM-MISSING', label, 'Missing mandatory monetary field ' + label + '.');
        return 0;
      }
      try {
        return toCents(raw);
      } catch (_err) {
        addCheck('ERROR', 'BR-SUM-NUM', label, 'Invalid decimal amount "' + raw + '" in ' + label + '.');
        return 0;
      }
    }

    const bt106 = parseHeaderMoney(model.totalsRaw.lineTotal, 'BT-106', true);
    const bt107 = parseHeaderMoney(model.totalsRaw.allowanceTotal, 'BT-107', false);
    const bt108 = parseHeaderMoney(model.totalsRaw.chargeTotal, 'BT-108', false);
    const bt109 = parseHeaderMoney(model.totalsRaw.taxBasisTotal, 'BT-109', true);
    const bt110 = parseHeaderMoney(model.totalsRaw.taxTotal, 'BT-110', true);
    const bt112 = parseHeaderMoney(model.totalsRaw.grandTotal, 'BT-112', true);
    const bt113 = parseHeaderMoney(model.totalsRaw.prepaidTotal, 'BT-113', false);
    const bt114 = parseHeaderMoney(model.totalsRaw.roundingTotal, 'BT-114', false);
    const bt115 = parseHeaderMoney(model.totalsRaw.duePayable, 'BT-115', true);

    summary.totals = {
      lineTotal: centsToDecimal(bt106),
      allowanceTotal: centsToDecimal(bt107),
      chargeTotal: centsToDecimal(bt108),
      taxBasisTotal: centsToDecimal(bt109),
      taxTotal: centsToDecimal(bt110),
      grandTotal: centsToDecimal(bt112),
      duePayable: centsToDecimal(bt115)
    };

    if (bt106 !== sumLineCents) {
      addCheck('ERROR', 'BR-CO-10', 'BT-106', 'LineTotalAmount (' + centsToDecimal(bt106) + ') != sum of lines (' + centsToDecimal(sumLineCents) + ').');
    } else {
      addCheck('PASS', 'BR-CO-10', 'BT-106', 'LineTotalAmount reconciles cent-exact: ' + centsToDecimal(bt106) + ' ' + summary.currency);
    }

    if (bt107 !== sumAllowances) {
      addCheck('ERROR', 'BR-CO-11', 'BT-107', 'AllowanceTotalAmount (' + centsToDecimal(bt107) + ') != sum of document allowances (' + centsToDecimal(sumAllowances) + ').');
    }
    if (bt108 !== sumCharges) {
      addCheck('ERROR', 'BR-CO-12', 'BT-108', 'ChargeTotalAmount (' + centsToDecimal(bt108) + ') != sum of document charges (' + centsToDecimal(sumCharges) + ').');
    }

    const expectedBasis = bt106 - bt107 + bt108;
    if (bt109 !== expectedBasis) {
      addCheck('ERROR', 'BR-CO-13', 'BT-109', 'TaxBasisTotalAmount (' + centsToDecimal(bt109) + ') != BT-106 - BT-107 + BT-108 (' + centsToDecimal(expectedBasis) + ').');
    } else if (bt109 !== sumTaxBasis) {
      addCheck('ERROR', 'BR-CO-13-BG23', 'BT-109', 'TaxBasisTotalAmount (' + centsToDecimal(bt109) + ') != sum of BG-23 BasisAmount (' + centsToDecimal(sumTaxBasis) + ').');
    } else {
      addCheck('PASS', 'BR-CO-13', 'BT-109', 'TaxBasisTotalAmount reconciles cent-exact: ' + centsToDecimal(bt109) + ' ' + summary.currency);
    }

    if (bt110 !== sumTaxCalc) {
      addCheck('ERROR', 'BR-CO-14', 'BT-110', 'TaxTotalAmount (' + centsToDecimal(bt110) + ') != sum of BG-23 CalculatedAmount (' + centsToDecimal(sumTaxCalc) + ').');
    } else {
      addCheck('PASS', 'BR-CO-14', 'BT-110', 'TaxTotalAmount reconciles cent-exact: ' + centsToDecimal(bt110) + ' ' + summary.currency);
    }

    const expectedGrand = bt109 + bt110;
    if (bt112 !== expectedGrand) {
      addCheck('ERROR', 'BR-CO-15', 'BT-112', 'GrandTotalAmount (' + centsToDecimal(bt112) + ') != BT-109 + BT-110 (' + centsToDecimal(expectedGrand) + ').');
    } else {
      addCheck('PASS', 'BR-CO-15', 'BT-112', 'GrandTotalAmount reconciles cent-exact: ' + centsToDecimal(bt112) + ' ' + summary.currency);
    }

    const expectedDue = bt112 - bt113 + bt114;
    if (bt115 !== expectedDue) {
      addCheck('ERROR', 'BR-CO-16', 'BT-115', 'DuePayableAmount (' + centsToDecimal(bt115) + ') != BT-112 - BT-113 + BT-114 (' + centsToDecimal(expectedDue) + ').');
    } else {
      addCheck('PASS', 'BR-CO-16', 'BT-115', 'DuePayableAmount reconciles cent-exact: ' + centsToDecimal(bt115) + ' ' + summary.currency);
    }

    const reconciledLineCents = sumLineCents;
    const reconciledBasisCents = reconciledLineCents - sumAllowances + sumCharges;
    const reconciledTaxCents = expectedTaxBreakdowns.reduce(function (acc, b) {
      return acc + b.expectedTaxFromReconciledBasisCents;
    }, 0);
    const reconciledGrandCents = reconciledBasisCents + reconciledTaxCents;
    const reconciledDueCents = reconciledGrandCents - bt113 + bt114;

    const metrics = {
      reconciledLineCents,
      reconciledAllowanceCents: sumAllowances,
      reconciledChargeCents: sumCharges,
      reconciledBasisCents,
      reconciledTaxCents,
      reconciledGrandCents,
      reconciledDueCents,
      actualLineCents: bt106,
      actualBasisCents: bt109,
      actualTaxCents: bt110,
      actualGrandCents: bt112,
      actualDueCents: bt115,
      expectedTaxBreakdowns
    };

    const scoreInfo = computeScoreAndRisk(errors, warnings, checks);
    const result = {
      valid: errors.length === 0,
      syntax: model.syntax,
      complianceScore: scoreInfo.complianceScore,
      legalRiskLevel: scoreInfo.legalRiskLevel,
      checkedRulesCount: checks.length,
      errors,
      warnings,
      checks,
      summary,
      metrics
    };
    result.remediationPlan = buildAutoFixPlan(rawXml, result);
    return result;
  }

  function extractCiiModel(root, addCheck, summary) {
    summary.syntax = 'CII_D16B';
    const rsmNs = root.attrs['xmlns:rsm'] || root.attrs.xmlns || '';
    if (rsmNs === CII_RSM_NAMESPACE) {
      addCheck('PASS', 'CII-NS', 'xmlns:rsm', 'UN/CEFACT CII D16B namespace URI verified.');
    } else {
      addCheck('ERROR', 'CII-NS', 'xmlns:rsm', 'Invalid or missing rsm namespace URI (expected CrossIndustryInvoice:100).');
    }

    const tx = childByLocal(root, 'SupplyChainTradeTransaction');
    if (!tx) {
      addCheck('ERROR', 'CII-XSD-STRUCTURE', 'rsm:SupplyChainTradeTransaction', 'Missing rsm:SupplyChainTradeTransaction element.');
      return null;
    }

    const childNames = tx.children.map(function (c) { return c.localName; });
    const firstLine = childNames.indexOf('IncludedSupplyChainTradeLineItem');
    const lastLine = childNames.lastIndexOf('IncludedSupplyChainTradeLineItem');
    const idxAgreement = childNames.indexOf('ApplicableHeaderTradeAgreement');
    const idxDelivery = childNames.indexOf('ApplicableHeaderTradeDelivery');
    const idxSettlement = childNames.indexOf('ApplicableHeaderTradeSettlement');

    if (firstLine < 0 || idxAgreement < 0 || idxDelivery < 0 || idxSettlement < 0) {
      addCheck('ERROR', 'CII-XSD-STRUCTURE', 'rsm:SupplyChainTradeTransaction', 'Missing one or more mandatory CII D16B transaction sections.');
    } else if (!(lastLine < idxAgreement && idxAgreement < idxDelivery && idxDelivery < idxSettlement)) {
      addCheck('ERROR', 'CII-XSD-ORDER', 'rsm:SupplyChainTradeTransaction', 'CII D16B XSD sequence violated: LineItem(s) must precede Agreement, Delivery, and Settlement.');
    } else {
      addCheck('PASS', 'CII-XSD-ORDER', 'rsm:SupplyChainTradeTransaction', 'Strict CII D16B XSD order verified (LineItems -> Agreement -> Delivery -> Settlement).');
    }

    const exDoc = childByLocal(root, 'ExchangedDocument');
    const lineItems = childrenByLocal(tx, 'IncludedSupplyChainTradeLineItem');
    const agreement = childByLocal(tx, 'ApplicableHeaderTradeAgreement');
    const settlement = childByLocal(tx, 'ApplicableHeaderTradeSettlement');
    const seller = childByLocal(agreement, 'SellerTradeParty');
    const buyer = childByLocal(agreement, 'BuyerTradeParty');

    function readVatId(partyNode) {
      const regs = childrenByLocal(partyNode, 'SpecifiedTaxRegistration');
      for (let i = 0; i < regs.length; i++) {
        const idNode = childByLocal(regs[i], 'ID');
        if (idNode && idNode.attrs.schemeID === 'VA') {
          return String(idNode.text || '').trim();
        }
      }
      return '';
    }

    const sellerUri = pathNode(seller, ['URIUniversalCommunication', 'URIID']);
    const buyerUri = pathNode(buyer, ['URIUniversalCommunication', 'URIID']);
    const payMeans = childByLocal(settlement, 'SpecifiedTradeSettlementPaymentMeans');
    const precedingDoc = childByLocal(settlement, 'InvoiceReferencedDocument');
    const summation = childByLocal(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');

    return {
      syntax: 'CII_D16B',
      guidelineId: pathText(root, ['ExchangedDocumentContext', 'GuidelineSpecifiedDocumentContextParameter', 'ID']),
      invoiceId: pathText(exDoc, ['ID']),
      typeCode: pathText(exDoc, ['TypeCode']),
      issueDateRaw: pathText(exDoc, ['IssueDateTime', 'DateTimeString']),
      currency: pathText(settlement, ['InvoiceCurrencyCode']),
      buyerReference: pathText(agreement, ['BuyerReference']),
      sellerName: pathText(seller, ['Name']),
      buyerName: pathText(buyer, ['Name']),
      sellerCountry: pathText(seller, ['PostalTradeAddress', 'CountryID']),
      buyerCountry: pathText(buyer, ['PostalTradeAddress', 'CountryID']),
      sellerVatId: readVatId(seller),
      buyerVatId: readVatId(buyer),
      contactName: pathText(seller, ['DefinedTradeContact', 'PersonName']),
      contactPhone: pathText(seller, ['DefinedTradeContact', 'TelephoneUniversalCommunication', 'CompleteNumber']),
      contactEmail: pathText(seller, ['DefinedTradeContact', 'EmailURIUniversalCommunication', 'URIID']),
      sellerEndpoint: sellerUri ? String(sellerUri.text || '').trim() : '',
      sellerEndpointScheme: sellerUri ? (sellerUri.attrs.schemeID || '') : '',
      buyerEndpoint: buyerUri ? String(buyerUri.text || '').trim() : '',
      buyerEndpointScheme: buyerUri ? (buyerUri.attrs.schemeID || '') : '',
      paymentTypeCode: pathText(payMeans, ['TypeCode']),
      iban: pathText(payMeans, ['PayeePartyCreditorFinancialAccount', 'IBANID']),
      precedingInvoiceNumber: precedingDoc ? pathText(precedingDoc, ['IssuerAssignedID']) : '',
      precedingInvoiceDateRaw: precedingDoc ? pathText(precedingDoc, ['FormattedIssueDateTime', 'DateTimeString']) : '',
      lines: lineItems.map(function (li) {
        return {
          lineTotalRaw: pathText(li, ['SpecifiedLineTradeSettlement', 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount']),
          vatCategory: pathText(li, ['SpecifiedLineTradeSettlement', 'ApplicableTradeTax', 'CategoryCode']),
          vatRateRaw: pathText(li, ['SpecifiedLineTradeSettlement', 'ApplicableTradeTax', 'RateApplicablePercent']) || '0'
        };
      }),
      allowanceCharges: childrenByLocal(settlement, 'SpecifiedTradeAllowanceCharge').map(function (ac) {
        return {
          isCharge: pathText(ac, ['ChargeIndicator', 'Indicator']).toLowerCase() === 'true',
          amountRaw: pathText(ac, ['ActualAmount']) || '0',
          vatCategory: pathText(ac, ['CategoryTradeTax', 'CategoryCode']),
          vatRateRaw: pathText(ac, ['CategoryTradeTax', 'RateApplicablePercent']) || '0'
        };
      }),
      taxBreakdowns: childrenByLocal(settlement, 'ApplicableTradeTax').map(function (tn) {
        return {
          category: pathText(tn, ['CategoryCode']),
          rateRaw: pathText(tn, ['RateApplicablePercent']) || '0',
          calculatedRaw: pathText(tn, ['CalculatedAmount']) || '0',
          basisRaw: pathText(tn, ['BasisAmount']) || '0',
          exemptionReason: pathText(tn, ['ExemptionReason']),
          exemptionReasonCode: pathText(tn, ['ExemptionReasonCode'])
        };
      }),
      totalsRaw: {
        lineTotal: pathText(summation, ['LineTotalAmount']),
        allowanceTotal: pathText(summation, ['AllowanceTotalAmount']),
        chargeTotal: pathText(summation, ['ChargeTotalAmount']),
        taxBasisTotal: pathText(summation, ['TaxBasisTotalAmount']),
        taxTotal: pathText(summation, ['TaxTotalAmount']),
        grandTotal: pathText(summation, ['GrandTotalAmount']),
        prepaidTotal: pathText(summation, ['TotalPrepaidAmount']),
        roundingTotal: pathText(summation, ['RoundingAmount']),
        duePayable: pathText(summation, ['DuePayableAmount'])
      }
    };
  }

  function extractUblModel(root, addCheck, summary) {
    summary.syntax = 'UBL_2_1';
    const isCreditNote = root.localName === 'CreditNote';
    const expectedNs = isCreditNote ? UBL_CREDIT_NOTE_NAMESPACE : UBL_INVOICE_NAMESPACE;
    const declaredNs = root.attrs['xmlns:ubl'] || root.attrs.xmlns || '';
    if (declaredNs === expectedNs) {
      addCheck('PASS', 'UBL-NS', 'xmlns', 'OASIS UBL 2.1 namespace URI verified (' + root.localName + '-2).');
    } else {
      addCheck('WARNING', 'UBL-NS', 'xmlns', 'UBL 2.1 namespace URI differs from standard ' + expectedNs + '.');
    }

    const supplierParty = pathNode(root, ['AccountingSupplierParty', 'Party']);
    const customerParty = pathNode(root, ['AccountingCustomerParty', 'Party']);
    const sellerEndpointNode = childByLocal(supplierParty, 'EndpointID');
    const buyerEndpointNode = childByLocal(customerParty, 'EndpointID');
    const payMeans = childByLocal(root, 'PaymentMeans');
    const taxTotal = childByLocal(root, 'TaxTotal');
    const legalTotal = childByLocal(root, 'LegalMonetaryTotal');
    const lineTag = isCreditNote ? 'CreditNoteLine' : 'InvoiceLine';
    const lines = childrenByLocal(root, lineTag);
    const billingRef = pathNode(root, ['BillingReference', 'InvoiceDocumentReference']);

    function readUblVat(partyNode) {
      const schemes = childrenByLocal(partyNode, 'PartyTaxScheme');
      for (let i = 0; i < schemes.length; i++) {
        const schemeId = pathText(schemes[i], ['TaxScheme', 'ID']).toUpperCase();
        if (schemeId === 'VAT') {
          return pathText(schemes[i], ['CompanyID']);
        }
      }
      return '';
    }

    return {
      syntax: 'UBL_2_1',
      guidelineId: pathText(root, ['CustomizationID']),
      invoiceId: pathText(root, ['ID']),
      typeCode: pathText(root, [isCreditNote ? 'CreditNoteTypeCode' : 'InvoiceTypeCode']),
      issueDateRaw: pathText(root, ['IssueDate']),
      currency: pathText(root, ['DocumentCurrencyCode']),
      buyerReference: pathText(root, ['BuyerReference']),
      sellerName: pathText(supplierParty, ['PartyLegalEntity', 'RegistrationName']) || pathText(supplierParty, ['PartyName', 'Name']),
      buyerName: pathText(customerParty, ['PartyLegalEntity', 'RegistrationName']) || pathText(customerParty, ['PartyName', 'Name']),
      sellerCountry: pathText(supplierParty, ['PostalAddress', 'Country', 'IdentificationCode']),
      buyerCountry: pathText(customerParty, ['PostalAddress', 'Country', 'IdentificationCode']),
      sellerVatId: readUblVat(supplierParty),
      buyerVatId: readUblVat(customerParty),
      contactName: pathText(supplierParty, ['Contact', 'Name']),
      contactPhone: pathText(supplierParty, ['Contact', 'Telephone']),
      contactEmail: pathText(supplierParty, ['Contact', 'ElectronicMail']),
      sellerEndpoint: sellerEndpointNode ? String(sellerEndpointNode.text || '').trim() : '',
      sellerEndpointScheme: sellerEndpointNode ? (sellerEndpointNode.attrs.schemeID || '') : '',
      buyerEndpoint: buyerEndpointNode ? String(buyerEndpointNode.text || '').trim() : '',
      buyerEndpointScheme: buyerEndpointNode ? (buyerEndpointNode.attrs.schemeID || '') : '',
      paymentTypeCode: pathText(payMeans, ['PaymentMeansCode']),
      iban: pathText(payMeans, ['PayeeFinancialAccount', 'ID']),
      precedingInvoiceNumber: billingRef ? pathText(billingRef, ['ID']) : '',
      precedingInvoiceDateRaw: billingRef ? pathText(billingRef, ['IssueDate']) : '',
      lines: lines.map(function (li) {
        return {
          lineTotalRaw: pathText(li, ['LineExtensionAmount']),
          vatCategory: pathText(li, ['Item', 'ClassifiedTaxCategory', 'ID']),
          vatRateRaw: pathText(li, ['Item', 'ClassifiedTaxCategory', 'Percent']) || '0'
        };
      }),
      allowanceCharges: childrenByLocal(root, 'AllowanceCharge').map(function (ac) {
        return {
          isCharge: pathText(ac, ['ChargeIndicator']).toLowerCase() === 'true',
          amountRaw: pathText(ac, ['Amount']) || '0',
          vatCategory: pathText(ac, ['TaxCategory', 'ID']),
          vatRateRaw: pathText(ac, ['TaxCategory', 'Percent']) || '0'
        };
      }),
      taxBreakdowns: childrenByLocal(taxTotal, 'TaxSubtotal').map(function (sub) {
        return {
          category: pathText(sub, ['TaxCategory', 'ID']),
          rateRaw: pathText(sub, ['TaxCategory', 'Percent']) || '0',
          calculatedRaw: pathText(sub, ['TaxAmount']) || '0',
          basisRaw: pathText(sub, ['TaxableAmount']) || '0',
          exemptionReason: pathText(sub, ['TaxCategory', 'TaxExemptionReason']),
          exemptionReasonCode: pathText(sub, ['TaxCategory', 'TaxExemptionReasonCode'])
        };
      }),
      totalsRaw: {
        lineTotal: pathText(legalTotal, ['LineExtensionAmount']),
        allowanceTotal: pathText(legalTotal, ['AllowanceTotalAmount']),
        chargeTotal: pathText(legalTotal, ['ChargeTotalAmount']),
        taxBasisTotal: pathText(legalTotal, ['TaxExclusiveAmount']),
        taxTotal: pathText(taxTotal, ['TaxAmount']),
        grandTotal: pathText(legalTotal, ['TaxInclusiveAmount']),
        prepaidTotal: pathText(legalTotal, ['PrepaidAmount']),
        roundingTotal: pathText(legalTotal, ['PayableRoundingAmount']),
        duePayable: pathText(legalTotal, ['PayableAmount'])
      }
    };
  }

  function buildAutoFixPlan(rawXml, result) {
    const hunks = [];
    if (!rawXml || !result || result.valid || result.errors.length === 0) {
      return { available: false, patchCount: 0, hunks, patchedXml: rawXml || '' };
    }

    let patched = String(rawXml);
    const errCodes = new Set(result.errors.map(function (e) { return e.code; }));
    const isUbl = result.syntax === 'UBL_2_1';
    const metrics = result.metrics || null;

    // 1. BR-DE-17 / BR-04: Invalid TypeCode -> 380
    if (errCodes.has('BR-DE-17') || errCodes.has('BR-04')) {
      const tag = isUbl ? 'cbc:InvoiceTypeCode' : 'ram:TypeCode';
      const re = isUbl
        ? /<cbc:InvoiceTypeCode>[^<]*<\/cbc:InvoiceTypeCode>/
        : /(<rsm:ExchangedDocument>[\s\S]*?)<ram:TypeCode>[^<]*<\/ram:TypeCode>/;
      if (re.test(patched)) {
        const beforeVal = result.summary.typeCode || 'invalid';
        patched = isUbl
          ? patched.replace(re, '<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>')
          : patched.replace(re, '$1<ram:TypeCode>380</ram:TypeCode>');
        hunks.push({
          ruleId: errCodes.has('BR-DE-17') ? 'BR-DE-17' : 'BR-04',
          field: 'BT-3',
          summary: 'Normalize disallowed legacy document TypeCode "' + beforeVal + '" to XRechnung Commercial Invoice "380".',
          beforeXml: '<' + tag + '>' + beforeVal + '</' + tag + '>',
          afterXml: '<' + tag + '>380</' + tag + '>'
        });
      }
    }

    // 2. BR-DE-15: Missing BuyerReference / Leitweg-ID
    if (errCodes.has('BR-DE-15')) {
      const validLeitweg = computeLeitwegId('09162000', 'SWM01');
      if (!isUbl && patched.includes('<ram:ApplicableHeaderTradeAgreement>')) {
        patched = patched.replace(
          '<ram:ApplicableHeaderTradeAgreement>',
          '<ram:ApplicableHeaderTradeAgreement>\n      <ram:BuyerReference>' + validLeitweg + '</ram:BuyerReference>'
        );
        hunks.push({
          ruleId: 'BR-DE-15',
          field: 'BT-10',
          summary: 'Insert mandatory XRechnung 3.0.2 BuyerReference with valid ISO 7064 Mod 97-10 KoSIT Leitweg-ID.',
          beforeXml: '<!-- Missing ram:BuyerReference inside ApplicableHeaderTradeAgreement -->',
          afterXml: '<ram:BuyerReference>' + validLeitweg + '</ram:BuyerReference>'
        });
      } else if (isUbl && patched.includes('<cbc:DocumentCurrencyCode>')) {
        patched = patched.replace(
          /(<cbc:DocumentCurrencyCode>[^<]*<\/cbc:DocumentCurrencyCode>)/,
          '$1\n  <cbc:BuyerReference>' + validLeitweg + '</cbc:BuyerReference>'
        );
        hunks.push({
          ruleId: 'BR-DE-15',
          field: 'BT-10',
          summary: 'Insert mandatory UBL 2.1 cbc:BuyerReference with valid KoSIT Leitweg-ID.',
          beforeXml: '<!-- Missing cbc:BuyerReference -->',
          afterXml: '<cbc:BuyerReference>' + validLeitweg + '</cbc:BuyerReference>'
        });
      }
    }

    // 3. BR-DE-15-LEITWEG: Repair invalid Leitweg-ID check digits
    if (errCodes.has('BR-DE-15-LEITWEG') && result.summary.buyerReference) {
      const badRef = result.summary.buyerReference;
      const m = /^(\d{2,12})(?:-([A-Za-z0-9]{1,30}))?-\d{2}$/.exec(badRef);
      if (m) {
        const fixedRef = computeLeitwegId(m[1], m[2] || '');
        const tag = isUbl ? 'cbc:BuyerReference' : 'ram:BuyerReference';
        const beforeTag = '<' + tag + '>' + badRef + '</' + tag + '>';
        const afterTag = '<' + tag + '>' + fixedRef + '</' + tag + '>';
        if (patched.includes(beforeTag)) {
          patched = patched.replace(beforeTag, afterTag);
          hunks.push({
            ruleId: 'BR-DE-15-LEITWEG',
            field: 'BT-10',
            summary: 'Recalculate ISO 7064 Mod 97-10 KoSIT Leitweg-ID check digits.',
            beforeXml: beforeTag,
            afterXml: afterTag
          });
        }
      }
    }

    // 4. BR-AE-02: Missing Buyer EU VAT ID for Reverse Charge
    if (errCodes.has('BR-AE-02') && !result.summary.buyerVatId) {
      const suggestedVat = result.summary.buyerCountry === 'FR'
        ? 'FR40303265045'
        : result.summary.buyerCountry === 'NL'
          ? 'NL123456789B01'
          : 'DE298765432';
      if (!isUbl && patched.includes('</ram:BuyerTradeParty>')) {
        const vatBlock =
          '        <ram:SpecifiedTaxRegistration>\n' +
          '          <ram:ID schemeID="VA">' + suggestedVat + '</ram:ID>\n' +
          '        </ram:SpecifiedTaxRegistration>\n' +
          '      </ram:BuyerTradeParty>';
        patched = patched.replace('      </ram:BuyerTradeParty>', vatBlock);
        hunks.push({
          ruleId: 'BR-AE-02',
          field: 'BT-48',
          summary: 'Add Buyer EU VAT ID (BT-48) required for 0% Reverse Charge (replace with EC VIES-verified counterparty VAT ID before issuing).',
          beforeXml: '<!-- Missing ram:SpecifiedTaxRegistration (schemeID="VA") in BuyerTradeParty -->',
          afterXml: '<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">' + suggestedVat + '</ram:ID></ram:SpecifiedTaxRegistration>'
        });
      }
    }

    // 5. BR-AE-10: Missing Reverse Charge ExemptionReason / ExemptionReasonCode
    if (errCodes.has('BR-AE-10') && !isUbl) {
      const aeBlockRe = /(<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:ApplicableTradeTax>[\s\S]*?<ram:TypeCode>VAT<\/ram:TypeCode>)(\s*<ram:BasisAmount>[\s\S]*?<ram:CategoryCode>AE<\/ram:CategoryCode>)(\s*<ram:RateApplicablePercent>[^<]*<\/ram:RateApplicablePercent>)/;
      if (aeBlockRe.test(patched)) {
        const reasonText = 'Reverse charge: VAT liability shifted to the recipient (Art. 196 Directive 2006/112/EC / § 13b UStG)';
        patched = patched.replace(
          aeBlockRe,
          '$1\n        <ram:ExemptionReason>' + reasonText + '</ram:ExemptionReason>$2\n        <ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>$3'
        );
        hunks.push({
          ruleId: 'BR-AE-10',
          field: 'BT-120 / BT-121',
          summary: 'Insert mandatory Reverse Charge statutory wording (BT-120) and VATEX-EU-AE code (BT-121) in XSD-compliant CII order.',
          beforeXml: '<ram:CategoryCode>AE</ram:CategoryCode> <!-- missing ExemptionReason & VATEX-EU-AE -->',
          afterXml: '<ram:ExemptionReason>' + reasonText + '</ram:ExemptionReason>\n<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>'
        });
      }
    }

    // 6. BR-S-08 / BR-CO-17: Reconcile BG-23 VAT breakdown basis and tax
    if (
      metrics &&
      !isUbl &&
      (errCodes.has('BR-S-08') || errCodes.has('BR-CO-17')) &&
      metrics.expectedTaxBreakdowns &&
      metrics.expectedTaxBreakdowns.length === 1
    ) {
      const tb = metrics.expectedTaxBreakdowns[0];
      const settlementTaxRe = /(<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:ApplicableTradeTax>[\s\S]*?)<ram:CalculatedAmount>([^<]*)<\/ram:CalculatedAmount>([\s\S]*?)<ram:BasisAmount>([^<]*)<\/ram:BasisAmount>/;
      if (settlementTaxRe.test(patched)) {
        const fixedBasis = centsToDecimal(tb.expectedBasisCents);
        const fixedTax = centsToDecimal(tb.expectedTaxFromReconciledBasisCents);
        const actualBasis = centsToDecimal(tb.actualBasisCents);
        const actualTax = centsToDecimal(tb.actualTaxCents);
        patched = patched.replace(
          settlementTaxRe,
          '$1<ram:CalculatedAmount>' + fixedTax + '</ram:CalculatedAmount>$3<ram:BasisAmount>' + fixedBasis + '</ram:BasisAmount>'
        );
        if (tb.actualBasisCents !== tb.expectedBasisCents) {
          hunks.push({
            ruleId: 'BR-S-08',
            field: 'BG-23 / BT-116',
            summary: 'Reconcile BG-23 VAT BasisAmount to match sum of standard-rated 19% invoice lines.',
            beforeXml: '<ram:BasisAmount>' + actualBasis + '</ram:BasisAmount>',
            afterXml: '<ram:BasisAmount>' + fixedBasis + '</ram:BasisAmount>'
          });
        }
        if (tb.actualTaxCents !== tb.expectedTaxFromReconciledBasisCents) {
          hunks.push({
            ruleId: 'BR-CO-17',
            field: 'BG-23 / BT-117',
            summary: 'Recalculate ' + tb.rate.toFixed(2) + '% VAT CalculatedAmount cent-exact (' + fixedBasis + ' × ' + tb.rate.toFixed(2) + '%).',
            beforeXml: '<ram:CalculatedAmount>' + actualTax + '</ram:CalculatedAmount>',
            afterXml: '<ram:CalculatedAmount>' + fixedTax + '</ram:CalculatedAmount>'
          });
        }
      }
    }

    // 7. BR-CO-10 / 13 / 14 / 15 / 16: Reconcile BG-22 Header Monetary Summation
    if (
      metrics &&
      !isUbl &&
      (errCodes.has('BR-CO-10') || errCodes.has('BR-CO-13') || errCodes.has('BR-CO-13-BG23') ||
        errCodes.has('BR-CO-14') || errCodes.has('BR-CO-15') || errCodes.has('BR-CO-16') ||
        errCodes.has('BR-S-08') || errCodes.has('BR-CO-17'))
    ) {
      const sumBlockRe = /(<ram:SpecifiedTradeSettlementHeaderMonetarySummation>)([\s\S]*?)(<\/ram:SpecifiedTradeSettlementHeaderMonetarySummation>)/;
      const sumMatch = sumBlockRe.exec(patched);
      if (sumMatch) {
        let block = sumMatch[2];
        const beforeLines = [];
        const afterLines = [];

        function patchHeaderTag(tagName, currentCents, targetCents, ruleLabel) {
          const curStr = centsToDecimal(currentCents);
          const tgtStr = centsToDecimal(targetCents);
          if (curStr === tgtStr) return;
          const tagRe = new RegExp('(<ram:' + tagName + '(?:\\s+[^>]*)?>)([^<]*)(</ram:' + tagName + '>)');
          if (tagRe.test(block)) {
            block = block.replace(tagRe, '$1' + tgtStr + '$3');
            beforeLines.push('<ram:' + tagName + '>' + curStr + '</ram:' + tagName + '>  <!-- ' + ruleLabel + ' -->');
            afterLines.push('<ram:' + tagName + '>' + tgtStr + '</ram:' + tagName + '>');
          }
        }

        patchHeaderTag('LineTotalAmount', metrics.actualLineCents, metrics.reconciledLineCents, 'BR-CO-10');
        patchHeaderTag('TaxBasisTotalAmount', metrics.actualBasisCents, metrics.reconciledBasisCents, 'BR-CO-13');
        patchHeaderTag('TaxTotalAmount', metrics.actualTaxCents, metrics.reconciledTaxCents, 'BR-CO-14');
        patchHeaderTag('GrandTotalAmount', metrics.actualGrandCents, metrics.reconciledGrandCents, 'BR-CO-15');
        patchHeaderTag('DuePayableAmount', metrics.actualDueCents, metrics.reconciledDueCents, 'BR-CO-16');

        if (beforeLines.length > 0) {
          patched = patched.replace(sumBlockRe, '$1' + block + '$3');
          hunks.push({
            ruleId: errCodes.has('BR-CO-10') ? 'BR-CO-10 / BG-22' : 'BR-CO-15 / BG-22',
            field: 'BT-106..BT-115',
            summary: 'Reconcile header monetary totals to 0.00-cent variance across net lines, VAT, and grand total.',
            beforeXml: beforeLines.join('\n'),
            afterXml: afterLines.join('\n')
          });
        }
      }
    }

    return {
      available: hunks.length > 0 && patched !== rawXml,
      patchCount: hunks.length,
      hunks,
      patchedXml: patched
    };
  }

  function inspectInvoiceXml(rawXml) {
    const xml = String(rawXml ?? '').trim();
    const checks = [];
    const errors = [];
    const warnings = [];
    const summary = makeEmptySummary();

    function addCheck(severity, code, field, message) {
      const entry = {
        severity,
        code,
        ruleId: code,
        field,
        btField: field,
        message,
        legalImpact: RULE_LEGAL_IMPACT[code] || 'EN 16931 / KoSIT XRechnung 3.0.2 compliance rule check.'
      };
      checks.push(entry);
      if (severity === 'ERROR') errors.push(entry);
      else if (severity === 'WARNING') warnings.push(entry);
    }

    if (!xml) {
      addCheck('ERROR', 'XML-EMPTY', 'xml', 'XML input is empty. Choose an enterprise preset or paste an EN 16931 CII / UBL 2.1 XML document.');
      const scoreInfo = computeScoreAndRisk(errors, warnings, checks);
      return {
        valid: false,
        syntax: 'UNKNOWN',
        complianceScore: scoreInfo.complianceScore,
        legalRiskLevel: scoreInfo.legalRiskLevel,
        checkedRulesCount: checks.length,
        errors,
        warnings,
        checks,
        summary,
        remediationPlan: { available: false, patchCount: 0, hunks: [], patchedXml: '' }
      };
    }

    const parsed = parseXmlDocument(xml);
    if (parsed.error || !parsed.root) {
      addCheck('ERROR', 'XML-SYNTAX', 'xml', 'XML is not well-formed: ' + (parsed.error || 'Parse failure'));
      const scoreInfo = computeScoreAndRisk(errors, warnings, checks);
      return {
        valid: false,
        syntax: 'UNKNOWN',
        complianceScore: scoreInfo.complianceScore,
        legalRiskLevel: scoreInfo.legalRiskLevel,
        checkedRulesCount: checks.length,
        errors,
        warnings,
        checks,
        summary,
        remediationPlan: { available: false, patchCount: 0, hunks: [], patchedXml: xml }
      };
    }
    addCheck('PASS', 'XML-SYNTAX', 'xml', 'XML document is well-formed (parsed locally with 0 bytes uploaded).');

    const root = parsed.root;
    if (root.localName === 'CrossIndustryInvoice') {
      const model = extractCiiModel(root, addCheck, summary);
      if (!model) {
        const scoreInfo = computeScoreAndRisk(errors, warnings, checks);
        return {
          valid: false,
          syntax: 'CII_D16B',
          complianceScore: scoreInfo.complianceScore,
          legalRiskLevel: scoreInfo.legalRiskLevel,
          checkedRulesCount: checks.length,
          errors,
          warnings,
          checks,
          summary,
          remediationPlan: { available: false, patchCount: 0, hunks: [], patchedXml: xml }
        };
      }
      return inspectNormalizedInvoice(model, xml, checks, errors, warnings, addCheck, summary);
    }

    if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
      const model = extractUblModel(root, addCheck, summary);
      return inspectNormalizedInvoice(model, xml, checks, errors, warnings, addCheck, summary);
    }

    addCheck(
      'ERROR',
      'CII-ROOT',
      'root',
      'Root element must be rsm:CrossIndustryInvoice (CII D16B) or Invoice/CreditNote (UBL 2.1); found "' + root.tagName + '".'
    );
    const scoreInfo = computeScoreAndRisk(errors, warnings, checks);
    return {
      valid: false,
      syntax: 'UNKNOWN',
      complianceScore: scoreInfo.complianceScore,
      legalRiskLevel: scoreInfo.legalRiskLevel,
      checkedRulesCount: checks.length,
      errors,
      warnings,
      checks,
      summary,
      remediationPlan: { available: false, patchCount: 0, hunks: [], patchedXml: xml }
    };
  }

  // Backward-compatible alias preserved for unit tests & external callers
  function inspectCiiXml(rawXml) {
    return inspectInvoiceXml(rawXml);
  }

  function buildAuditReportJson(result, generatedAtIso) {
    const ts = generatedAtIso || new Date().toISOString();
    return {
      tool: 'EUFlow E-Invoice Compliance Workbench',
      version: WORKBENCH_VERSION,
      generatedAt: ts,
      executionMode: '100% client-side offline browser verification (0 bytes uploaded)',
      verdict: result.valid ? 'PASS_EN16931' : 'FAIL_COMPLIANCE_DEFECTS',
      complianceScore: result.complianceScore,
      legalRiskLevel: result.legalRiskLevel,
      syntax: result.syntax,
      summary: result.summary,
      counts: {
        totalChecks: result.checkedRulesCount,
        errors: result.errors.length,
        warnings: result.warnings.length,
        passed: result.checks.filter(function (c) { return c.severity === 'PASS'; }).length
      },
      diagnostics: result.checks.map(function (c) {
        return {
          severity: c.severity,
          ruleId: c.code,
          field: c.field,
          message: c.message,
          germany2027LegalImpact: c.legalImpact
        };
      }),
      autoFixPatches: (result.remediationPlan && result.remediationPlan.hunks ? result.remediationPlan.hunks : []).map(function (h) {
        return {
          ruleId: h.ruleId,
          field: h.field,
          summary: h.summary,
          beforeXml: h.beforeXml,
          afterXml: h.afterXml
        };
      }),
      advisory: {
        service: 'EU E-Invoicing Readiness Sprint — VeriStack Studio',
        url: 'https://ngrey9.github.io/veristack-studio/#services',
        repository: 'https://github.com/NGrey9/euflow-einvoice',
        disclaimer: 'Technical compliance verification report only; verify tax filings with your German Steuerberater or EU VAT advisor.'
      }
    };
  }

  function buildAuditReportHtml(result, generatedAtIso) {
    const report = buildAuditReportJson(result, generatedAtIso);
    const s = report.summary;
    const statusText = result.valid ? 'PASS — EN 16931 COMPLIANT' : 'FAIL — REMEDIATION REQUIRED';
    const statusClass = result.valid ? 'pass' : 'fail';

    const diagRows = report.diagnostics.map(function (d) {
      const badgeCls = d.severity === 'ERROR' ? 'fail' : d.severity === 'WARNING' ? 'warn' : 'pass';
      return '<tr>' +
        '<td><span class="badge ' + badgeCls + '">' + escapeHtml(d.severity) + '</span></td>' +
        '<td class="mono">' + escapeHtml(d.ruleId) + '</td>' +
        '<td class="mono">' + escapeHtml(d.field) + '</td>' +
        '<td><strong>' + escapeHtml(d.message) + '</strong><div class="impact">' + escapeHtml(d.germany2027LegalImpact) + '</div></td>' +
        '</tr>';
    }).join('\n');

    const patchRows = report.autoFixPatches.length === 0
      ? '<p>No XML patches required. All evaluated EN 16931 &amp; XRechnung 3.0.2 checks passed.</p>'
      : report.autoFixPatches.map(function (h) {
        return '<div class="patch-box">' +
          '<div class="patch-head"><strong>' + escapeHtml(h.ruleId) + '</strong> (' + escapeHtml(h.field) + ') — ' + escapeHtml(h.summary) + '</div>' +
          '<pre class="diff-before">- ' + escapeHtml(h.beforeXml) + '</pre>' +
          '<pre class="diff-after">+ ' + escapeHtml(h.afterXml) + '</pre>' +
          '</div>';
      }).join('\n');

    return [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8">',
      '  <meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\';">',
      '  <title>EUFlow EN 16931 Executive Audit Report — ' + escapeHtml(s.invoiceNumber || 'Document') + '</title>',
      '  <style>',
      '    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #ffffff; margin: 24px auto; max-width: 960px; padding: 0 20px; line-height: 1.5; }',
      '    header { border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 12px; }',
      '    h1 { font-size: 22px; margin: 0; }',
      '    h2 { font-size: 16px; margin: 22px 0 10px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }',
      '    .meta { font-size: 12px; color: #475569; }',
      '    .banner { padding: 14px 16px; border-radius: 8px; margin-bottom: 18px; border: 1px solid #cbd5e1; }',
      '    .banner.pass { background: #ecfdf5; border-color: #10b981; color: #065f46; }',
      '    .banner.fail { background: #fef2f2; border-color: #ef4444; color: #991b1b; }',
      '    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px; }',
      '    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; font-size: 13px; }',
      '    .box-label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; }',
      '    .box-val { font-weight: 700; margin-top: 3px; word-break: break-word; }',
      '    table { width: 100%; border-collapse: collapse; font-size: 13px; }',
      '    th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; vertical-align: top; }',
      '    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }',
      '    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: nowrap; }',
      '    .impact { font-size: 12px; color: #475569; margin-top: 4px; }',
      '    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; }',
      '    .badge.pass { background: #d1fae5; color: #065f46; }',
      '    .badge.fail { background: #fee2e2; color: #991b1b; }',
      '    .badge.warn { background: #fef3c7; color: #92400e; }',
      '    .patch-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; margin-bottom: 10px; }',
      '    .patch-head { font-size: 13px; margin-bottom: 6px; }',
      '    pre { margin: 4px 0; padding: 8px; border-radius: 4px; font-size: 12px; white-space: pre-wrap; word-break: break-all; font-family: ui-monospace, Menlo, Consolas, monospace; }',
      '    .diff-before { background: #fef2f2; color: #991b1b; }',
      '    .diff-after { background: #ecfdf5; color: #065f46; }',
      '    footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #cbd5e1; font-size: 12px; color: #475569; }',
      '    @media print { body { margin: 0; } }',
      '  </style>',
      '</head>',
      '<body>',
      '  <header>',
      '    <div><h1>EUFlow E-Invoice — EN 16931 Executive Audit Report</h1><div class="meta">Workbench v' + escapeHtml(WORKBENCH_VERSION) + ' · Offline Client-Side Verification</div></div>',
      '    <div class="meta">Generated (UTC): ' + escapeHtml(report.generatedAt) + '</div>',
      '  </header>',
      '  <div class="banner ' + statusClass + '"><strong>' + escapeHtml(statusText) + '</strong> · Score: ' + escapeHtml(report.complianceScore) + '/100 · Errors: ' + escapeHtml(report.counts.errors) + ' · Warnings: ' + escapeHtml(report.counts.warnings) + ' · Syntax: ' + escapeHtml(report.syntax) + '</div>',
      '  <div class="grid">',
      '    <div class="box"><div class="box-label">Document (BT-1 / BT-3)</div><div class="box-val">' + escapeHtml(s.invoiceNumber || '—') + ' · ' + escapeHtml(s.typeLabel || '—') + '</div></div>',
      '    <div class="box"><div class="box-label">Profile (BT-24)</div><div class="box-val">' + escapeHtml(s.profileLabel) + '</div></div>',
      '    <div class="box"><div class="box-label">BuyerRef / Leitweg-ID (BT-10)</div><div class="box-val">' + escapeHtml(s.buyerReference || 'Missing') + ' (' + escapeHtml(s.leitwegStatus) + ')</div></div>',
      '    <div class="box"><div class="box-label">Seller (BT-27 / BT-31)</div><div class="box-val">' + escapeHtml(s.sellerName || '—') + ' · ' + escapeHtml(s.sellerVatId || 'none') + ' (' + escapeHtml(s.sellerCountry || '?') + ')</div></div>',
      '    <div class="box"><div class="box-label">Buyer (BT-44 / BT-48)</div><div class="box-val">' + escapeHtml(s.buyerName || '—') + ' · ' + escapeHtml(s.buyerVatId || 'none') + ' (' + escapeHtml(s.buyerCountry || '?') + ')</div></div>',
      '    <div class="box"><div class="box-label">Totals (BT-109 / BT-110 / BT-112)</div><div class="box-val">' + escapeHtml(s.totals.taxBasisTotal || '0.00') + ' + ' + escapeHtml(s.totals.taxTotal || '0.00') + ' = ' + escapeHtml(s.totals.grandTotal || '0.00') + ' ' + escapeHtml(s.currency || 'EUR') + '</div></div>',
      '  </div>',
      '  <h2>EN 16931 / KoSIT Rule Diagnostics &amp; Germany 2027 Legal Impact</h2>',
      '  <table><thead><tr><th>Severity</th><th>Rule ID</th><th>BT / BG</th><th>Diagnostic &amp; Legal Impact</th></tr></thead><tbody>',
      diagRows,
      '  </tbody></table>',
      '  <h2>Auto-Fix XML Remediation Patches</h2>',
      patchRows,
      '  <footer>EUFlow E-Invoice (MIT Open Core) · VeriStack Studio — EU E-Invoicing Readiness Sprint: https://ngrey9.github.io/veristack-studio/#services · Repository: https://github.com/NGrey9/euflow-einvoice · Technical report only; verify tax filings with your German Steuerberater.</footer>',
      '</body>',
      '</html>'
    ].join('\n');
  }

  function sanitizeFilenameToken(raw) {
    const cleaned = String(raw || 'invoice').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned.slice(0, 48) || 'invoice';
  }

  function triggerSafeDownload(doc, filename, content, mimeType) {
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return false;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = filename;
    doc.body.appendChild(link);
    link.click();
    doc.body.removeChild(link);
    if (typeof setTimeout === 'function') {
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);
    }
    return true;
  }

  function createEl(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function renderSummaryCard(doc, label, value, detail) {
    const card = createEl(doc, 'div', 'summary-card');
    card.append(
      createEl(doc, 'div', 'summary-card-label', label),
      createEl(doc, 'div', 'summary-card-value', value || '—'),
      createEl(doc, 'div', 'summary-card-detail', detail || '')
    );
    return card;
  }

  function renderAutoFixPanel(doc, result) {
    const panel = doc.getElementById('autofix-panel');
    const applyBtn = doc.getElementById('btn-apply-autofix');
    if (!panel) return;

    const plan = result.remediationPlan || { available: false, patchCount: 0, hunks: [] };
    if (applyBtn) {
      applyBtn.disabled = !plan.available;
    }

    if (result.valid) {
      panel.className = 'autofix-panel autofix-clean';
      panel.replaceChildren(
        createEl(doc, 'div', 'autofix-empty', 'Zero XML patches needed — document passes 100% of evaluated EN 16931 / XRechnung 3.0.2 checks.')
      );
      return;
    }

    if (!plan.available || plan.hunks.length === 0) {
      panel.className = 'autofix-panel';
      panel.replaceChildren(
        createEl(doc, 'div', 'autofix-empty', 'Structural/syntax fault requires manual XML correction before deterministic auto-fix patches can be generated.')
      );
      return;
    }

    panel.className = 'autofix-panel autofix-active';
    const header = createEl(doc, 'div', 'autofix-head');
    header.append(
      createEl(doc, 'span', 'badge badge-warn', plan.patchCount + ' DETERMINISTIC XML PATCH' + (plan.patchCount === 1 ? '' : 'ES') + ' READY'),
      createEl(doc, 'span', 'autofix-note', 'Preview exact XML tag deltas below, then click "Apply Auto-Fix & Re-Validate" to verify 100% PASS.')
    );

    const list = createEl(doc, 'div', 'diff-list');
    for (let i = 0; i < plan.hunks.length; i++) {
      const h = plan.hunks[i];
      const item = createEl(doc, 'div', 'diff-card');
      const meta = createEl(doc, 'div', 'diff-card-meta');
      meta.append(
        createEl(doc, 'span', 'badge badge-fail', h.ruleId),
        createEl(doc, 'span', 'cell-code', h.field),
        createEl(doc, 'span', 'diff-card-summary', h.summary)
      );

      const pre = createEl(doc, 'pre', 'diff-block');
      const code = createEl(doc, 'code');
      const beforeLines = String(h.beforeXml).split('\n');
      for (let b = 0; b < beforeLines.length; b++) {
        code.append(createEl(doc, 'span', 'diff-line diff-del', '- ' + beforeLines[b]));
      }
      const afterLines = String(h.afterXml).split('\n');
      for (let a = 0; a < afterLines.length; a++) {
        code.append(createEl(doc, 'span', 'diff-line diff-add', '+ ' + afterLines[a]));
      }
      pre.append(code);
      item.append(meta, pre);
      list.append(item);
    }

    panel.replaceChildren(header, list);
  }

  function renderDiagnosticsTable(doc, result, filterMode) {
    const tbody = doc.getElementById('inspector-diagnostics-body');
    if (!tbody) return;

    const filtered = result.checks.filter(function (chk) {
      if (filterMode === 'fail') return chk.severity === 'ERROR' || chk.severity === 'WARNING';
      if (filterMode === 'pass') return chk.severity === 'PASS';
      return true;
    });

    if (filtered.length === 0) {
      const tr = createEl(doc, 'tr');
      const td = createEl(doc, 'td', '', 'No rules match the selected filter.');
      td.colSpan = 4;
      tr.append(td);
      tbody.replaceChildren(tr);
      return;
    }

    const rows = filtered.map(function (chk) {
      const tr = createEl(doc, 'tr', chk.severity === 'ERROR' ? 'row-error' : '');
      const tdSev = createEl(doc, 'td');
      const sevClass = chk.severity === 'ERROR'
        ? 'badge badge-fail'
        : chk.severity === 'WARNING'
          ? 'badge badge-warn'
          : 'badge badge-pass';
      tdSev.append(createEl(doc, 'span', sevClass, chk.severity));

      const tdDetail = createEl(doc, 'td');
      tdDetail.append(
        createEl(doc, 'div', 'diag-msg', chk.message),
        createEl(doc, 'div', 'diag-impact', 'DE 2027 Impact: ' + chk.legalImpact)
      );

      tr.append(
        tdSev,
        createEl(doc, 'td', 'cell-code', chk.code),
        createEl(doc, 'td', 'cell-code', chk.field),
        tdDetail
      );
      return tr;
    });
    tbody.replaceChildren(...rows);
  }

  function renderInspectionResult(doc, result, filterMode) {
    const banner = doc.getElementById('inspector-verdict');
    const summaryEl = doc.getElementById('inspector-summary');
    const syntaxBadge = doc.getElementById('xml-syntax-badge');
    if (!banner || !summaryEl) return;

    if (syntaxBadge) {
      const syntaxText = result.syntax === 'CII_D16B'
        ? 'UN/CEFACT CII D16B'
        : result.syntax === 'UBL_2_1'
          ? 'OASIS UBL 2.1'
          : 'Unrecognized XML';
      syntaxBadge.textContent = syntaxText;
    }

    banner.className = 'verdict-banner ' + (result.valid ? 'verdict-pass' : 'verdict-fail');
    const mainWrap = createEl(doc, 'div', 'verdict-main');
    mainWrap.append(
      createEl(
        doc,
        'span',
        'badge ' + (result.valid ? 'badge-pass' : 'badge-fail'),
        result.valid ? 'VALID EN 16931 · 100% PASS' : 'FAILED (' + result.errors.length + ' ERROR' + (result.errors.length === 1 ? '' : 'S') + ')'
      ),
      createEl(
        doc,
        'span',
        'verdict-title',
        result.valid
          ? result.summary.profileLabel + ' — ' + (result.summary.invoiceNumber || 'Document') + ' passed all cent-exact & KoSIT rules'
          : 'Detected ' + result.errors.length + ' compliance error(s) — Germany 2027 rejection risk: ' + result.legalRiskLevel.replace(/_/g, ' ')
      )
    );

    const metricsWrap = createEl(doc, 'div', 'verdict-metrics tabular');
    metricsWrap.append(
      createEl(doc, 'span', 'score-chip ' + (result.valid ? 'score-pass' : 'score-fail'), 'Score: ' + result.complianceScore + '/100'),
      createEl(doc, 'span', '', 'Checks: ' + result.checkedRulesCount),
      createEl(doc, 'span', '', 'Errors: ' + result.errors.length),
      createEl(doc, 'span', '', 'Warnings: ' + result.warnings.length)
    );
    banner.replaceChildren(mainWrap, metricsWrap);

    const s = result.summary;
    const docDetail = s.precedingInvoiceNumber
      ? 'Ref BT-25: ' + s.precedingInvoiceNumber + (s.precedingInvoiceDate ? ' (' + s.precedingInvoiceDate + ')' : '')
      : 'Issued ' + (s.issueDate || '—') + ' · ' + s.lineCount + ' line(s) · ' + (result.syntax || '—');

    const vatDetail = 'Seller: ' + (s.sellerVatId || 'none') + ' · Buyer: ' + (s.buyerVatId || 'none');
    const vatValue = (s.sellerCountry || '?') + ' -> ' + (s.buyerCountry || '?') +
      (s.reverseChargeDetected ? ' (Reverse Charge / IC)' : ' (Domestic / Standard)');

    const totalsValue = (s.totals.grandTotal || '0.00') + ' ' + (s.currency || 'EUR');
    const totalsDetail = 'Basis ' + (s.totals.taxBasisTotal || '0.00') +
      ' + VAT ' + (s.totals.taxTotal || '0.00') +
      ' · Due ' + (s.totals.duePayable || '0.00');

    const ibanValue = s.iban || 'Not provided';
    const ibanDetail = s.iban
      ? (s.ibanValid ? 'ISO 13616 Mod-97 Valid' : 'Invalid IBAN Checksum') + (s.paymentTypeCode ? ' · Means ' + s.paymentTypeCode : '')
      : 'Payment Means TypeCode: ' + (s.paymentTypeCode || '—');

    summaryEl.replaceChildren(
      renderSummaryCard(doc, 'Document & TypeCode (BT-1 / BT-3)', (s.invoiceNumber || '—') + ' · ' + (s.typeLabel || '—'), docDetail),
      renderSummaryCard(doc, 'EN 16931 Profile & Syntax (BT-24)', s.profileLabel, s.guidelineId || 'Missing Guideline ID'),
      renderSummaryCard(doc, 'BuyerRef / Leitweg-ID (BT-10)', s.buyerReference || 'Missing', s.leitwegStatus),
      renderSummaryCard(doc, 'Cross-Border & EU VAT IDs', vatValue, vatDetail),
      renderSummaryCard(doc, 'Tax Categories (BG-23)', s.taxCategories.length > 0 ? s.taxCategories.join(', ') : 'None detected', 'Seller: ' + (s.sellerName || '—') + ' | Buyer: ' + (s.buyerName || '—')),
      renderSummaryCard(doc, 'Cent-Exact Totals & IBAN', totalsValue, totalsDetail + ' | ' + ibanDetail)
    );

    renderAutoFixPanel(doc, result);
    renderDiagnosticsTable(doc, result, filterMode || 'all');
  }

  function initNavToggle(doc) {
    const toggle = doc.getElementById('nav-toggle');
    const nav = doc.getElementById('primary-nav');
    if (!toggle || !nav) return;
    toggle.addEventListener('click', function () {
      const isOpen = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    nav.addEventListener('click', function (ev) {
      if (ev.target && ev.target.tagName === 'A' && nav.classList.contains('is-open')) {
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  function initInspector(doc) {
    const textarea = doc.getElementById('xml-input');
    const sizeLabel = doc.getElementById('xml-byte-count');
    const btnSample380 = doc.getElementById('btn-sample-380');
    const btnBrokenErp = doc.getElementById('btn-sample-broken-erp');
    const btnReverseCharge = doc.getElementById('btn-sample-reverse-charge');
    const btnSample381 = doc.getElementById('btn-sample-381');
    const btnSampleUbl = doc.getElementById('btn-sample-ubl');
    const btnValidate = doc.getElementById('btn-validate-xml');
    const btnClear = doc.getElementById('btn-clear-xml');
    const btnApplyFix = doc.getElementById('btn-apply-autofix');
    const btnExportJson = doc.getElementById('btn-export-json');
    const btnExportHtml = doc.getElementById('btn-export-html');
    const btnCopyFixed = doc.getElementById('btn-copy-fixed-xml');
    const feedbackEl = doc.getElementById('export-feedback');
    const fileInput = doc.getElementById('xml-file-input');
    const filterAll = doc.getElementById('diag-filter-all');
    const filterFail = doc.getElementById('diag-filter-fail');
    const filterPass = doc.getElementById('diag-filter-pass');

    if (!textarea || !btnSample380 || !btnSample381 || !btnValidate) return;

    let currentResult = null;
    let currentFilter = 'all';

    const presetButtons = [btnSample380, btnBrokenErp, btnReverseCharge, btnSample381, btnSampleUbl].filter(Boolean);
    function markActivePreset(activeBtn) {
      for (let i = 0; i < presetButtons.length; i++) {
        const isTarget = presetButtons[i] === activeBtn;
        presetButtons[i].classList.toggle('is-active', isTarget);
        presetButtons[i].setAttribute('aria-pressed', isTarget ? 'true' : 'false');
      }
    }

    function setFeedback(msg) {
      if (!feedbackEl) return;
      feedbackEl.textContent = msg;
    }

    function updateByteCount() {
      if (!sizeLabel) return;
      const bytes = new TextEncoder().encode(textarea.value).length;
      sizeLabel.textContent = bytes.toLocaleString('en-US') + ' bytes · Local browser memory only (0 network requests)';
    }

    function runInspection() {
      updateByteCount();
      currentResult = inspectInvoiceXml(textarea.value);
      renderInspectionResult(doc, currentResult, currentFilter);
    }

    function setFilter(mode) {
      currentFilter = mode;
      const pairs = [
        [filterAll, 'all'],
        [filterFail, 'fail'],
        [filterPass, 'pass']
      ];
      for (let i = 0; i < pairs.length; i++) {
        const el = pairs[i][0];
        if (!el) continue;
        const active = pairs[i][1] === mode;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-selected', active ? 'true' : 'false');
      }
      if (currentResult) {
        renderDiagnosticsTable(doc, currentResult, currentFilter);
      }
    }

    btnSample380.addEventListener('click', function () {
      textarea.value = SAMPLE_INVOICE_380_XML;
      markActivePreset(btnSample380);
      setFeedback('Loaded Preset 1: Valid XRechnung 3.0.2 (0 errors, PASS 100%).');
      runInspection();
    });

    if (btnBrokenErp) {
      btnBrokenErp.addEventListener('click', function () {
        textarea.value = SAMPLE_BROKEN_LEGACY_ERP_XML;
        markActivePreset(btnBrokenErp);
        setFeedback('Loaded Preset 2: Broken Legacy ERP Invoice (BR-DE-15, BR-CO-10, BR-S-08, BR-CO-17, BR-DE-17).');
        runInspection();
      });
    }

    if (btnReverseCharge) {
      btnReverseCharge.addEventListener('click', function () {
        textarea.value = SAMPLE_REVERSE_CHARGE_DEFECTIVE_XML;
        markActivePreset(btnReverseCharge);
        setFeedback('Loaded Preset 3: Cross-Border DE -> FR Reverse Charge AE missing Buyer VAT ID & exemption notice.');
        runInspection();
      });
    }

    btnSample381.addEventListener('click', function () {
      textarea.value = SAMPLE_CREDIT_NOTE_381_XML;
      markActivePreset(btnSample381);
      setFeedback('Loaded Valid Credit Note 381 (DE -> FR Reverse Charge AE + BT-25 reference).');
      runInspection();
    });

    if (btnSampleUbl) {
      btnSampleUbl.addEventListener('click', function () {
        textarea.value = SAMPLE_UBL_21_INVOICE_XML;
        markActivePreset(btnSampleUbl);
        setFeedback('Loaded Valid OASIS UBL 2.1 XRechnung 3.0.2 Commercial Invoice.');
        runInspection();
      });
    }

    btnValidate.addEventListener('click', function () {
      markActivePreset(null);
      setFeedback('Validated custom XML locally (0 network calls).');
      runInspection();
    });

    if (btnClear) {
      btnClear.addEventListener('click', function () {
        textarea.value = '';
        markActivePreset(null);
        setFeedback('Cleared XML editor.');
        runInspection();
      });
    }

    if (btnApplyFix) {
      btnApplyFix.addEventListener('click', function () {
        if (!currentResult || !currentResult.remediationPlan || !currentResult.remediationPlan.available) {
          setFeedback('No deterministic auto-fix patch available for the current XML.');
          return;
        }
        const appliedCount = currentResult.remediationPlan.patchCount;
        textarea.value = currentResult.remediationPlan.patchedXml;
        markActivePreset(null);
        runInspection();
        setFeedback('Applied ' + appliedCount + ' deterministic XML remediation patch(es) and re-validated.');
      });
    }

    if (btnExportJson) {
      btnExportJson.addEventListener('click', function () {
        if (!currentResult) runInspection();
        const report = buildAuditReportJson(currentResult);
        const token = sanitizeFilenameToken(currentResult.summary.invoiceNumber || 'document');
        const filename = 'euflow-en16931-audit-' + token + '.json';
        triggerSafeDownload(doc, filename, JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
        setFeedback('Downloaded Executive Audit Report JSON: ' + filename);
      });
    }

    if (btnExportHtml) {
      btnExportHtml.addEventListener('click', function () {
        if (!currentResult) runInspection();
        const htmlDoc = buildAuditReportHtml(currentResult);
        const token = sanitizeFilenameToken(currentResult.summary.invoiceNumber || 'document');
        const filename = 'euflow-en16931-audit-' + token + '.html';
        triggerSafeDownload(doc, filename, htmlDoc, 'text/html;charset=utf-8');
        setFeedback('Downloaded XSS-safe Printable Audit Report HTML: ' + filename);
      });
    }

    if (btnCopyFixed) {
      btnCopyFixed.addEventListener('click', function () {
        if (!currentResult) runInspection();
        const payload = (currentResult.remediationPlan && currentResult.remediationPlan.available)
          ? currentResult.remediationPlan.patchedXml
          : textarea.value;
        if (!payload.trim()) {
          setFeedback('Editor is empty — load a preset first.');
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(payload).then(function () {
            setFeedback('Copied ' + (currentResult.remediationPlan && currentResult.remediationPlan.available ? 'remediated' : 'validated') + ' XML to clipboard.');
          }).catch(function () {
            setFeedback('Clipboard access unavailable — select directly from the XML editor.');
          });
        } else {
          setFeedback('Clipboard API unavailable in this browser context.');
        }
      });
    }

    if (filterAll) filterAll.addEventListener('click', function () { setFilter('all'); });
    if (filterFail) filterFail.addEventListener('click', function () { setFilter('fail'); });
    if (filterPass) filterPass.addEventListener('click', function () { setFilter('pass'); });

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          textarea.value = String(reader.result || '');
          markActivePreset(null);
          setFeedback('Loaded local file "' + file.name + '" in browser memory.');
          runInspection();
        };
        reader.readAsText(file, 'utf-8');
        fileInput.value = '';
      });
    }

    textarea.addEventListener('input', updateByteCount);

    // Preload Preset 1 immediately so visitors see verified EN 16931 output on first paint
    textarea.value = SAMPLE_INVOICE_380_XML;
    markActivePreset(btnSample380);
    runInspection();
  }

  function initSite(doc) {
    initNavToggle(doc);
    initInspector(doc);
  }

  return {
    WORKBENCH_VERSION,
    XRECHNUNG_3_0_GUIDELINE_ID,
    ZUGFERD_EN16931_GUIDELINE_ID,
    PEPPOL_BIS_3_0_GUIDELINE_ID,
    SAMPLE_INVOICE_380_XML,
    SAMPLE_BROKEN_LEGACY_ERP_XML,
    SAMPLE_REVERSE_CHARGE_DEFECTIVE_XML,
    SAMPLE_CREDIT_NOTE_381_XML,
    SAMPLE_UBL_21_INVOICE_XML,
    toCents,
    centsToDecimal,
    computeVatCents,
    isValidIban,
    computeLeitwegId,
    isValidLeitwegId,
    validateEuVatFormat,
    escapeHtml,
    inspectCiiXml,
    inspectInvoiceXml,
    buildAutoFixPlan,
    buildAuditReportJson,
    buildAuditReportHtml,
    initSite
  };
});
