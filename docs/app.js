/* ==========================================================================
   EUFlow E-Invoice — Client-Side EN 16931 / XRechnung 3.0.2 XML Inspector
   100% browser-local execution · Zero uploads · Zero raw HTML DOM sinks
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

  const XRECHNUNG_3_0_GUIDELINE_ID =
    'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
  const ZUGFERD_EN16931_GUIDELINE_ID = 'urn:cen.eu:en16931:2017';
  const CII_RSM_NAMESPACE =
    'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';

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

  const ALLOWED_TYPE_CODES = new Set(['326', '380', '381', '384', '389', '875', '876', '877']);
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

  function inspectCiiXml(rawXml) {
    const xml = String(rawXml ?? '').trim();
    const checks = [];
    const errors = [];
    const warnings = [];

    function addCheck(severity, code, field, message) {
      const entry = { severity, code, field, message };
      checks.push(entry);
      if (severity === 'ERROR') errors.push(entry);
      else if (severity === 'WARNING') warnings.push(entry);
    }

    const summary = {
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

    if (!xml) {
      addCheck('ERROR', 'XML-EMPTY', 'xml', 'XML input is empty. Load a sample invoice or paste an EN 16931 CII XML document.');
      return { valid: false, checkedRulesCount: checks.length, errors, warnings, checks, summary };
    }

    const parsed = parseXmlDocument(xml);
    if (parsed.error || !parsed.root) {
      addCheck('ERROR', 'XML-SYNTAX', 'xml', 'XML is not well-formed: ' + (parsed.error || 'Parse failure'));
      return { valid: false, checkedRulesCount: checks.length, errors, warnings, checks, summary };
    }
    addCheck('PASS', 'XML-SYNTAX', 'xml', 'XML document is well-formed (parsed locally with zero upload).');

    const root = parsed.root;
    if (root.localName !== 'CrossIndustryInvoice') {
      addCheck('ERROR', 'CII-ROOT', 'root', 'Root element must be rsm:CrossIndustryInvoice (found "' + root.tagName + '").');
      return { valid: false, checkedRulesCount: checks.length, errors, warnings, checks, summary };
    }

    const rsmNs = root.attrs['xmlns:rsm'] || root.attrs.xmlns || '';
    if (rsmNs === CII_RSM_NAMESPACE) {
      addCheck('PASS', 'CII-NS', 'xmlns:rsm', 'UN/CEFACT CII D16B namespace URI verified.');
    } else {
      addCheck('ERROR', 'CII-NS', 'xmlns:rsm', 'Invalid or missing rsm namespace URI (expected CrossIndustryInvoice:100).');
    }

    // Strict CII D16B XSD transaction child sequence check
    const tx = childByLocal(root, 'SupplyChainTradeTransaction');
    if (!tx) {
      addCheck('ERROR', 'CII-XSD-STRUCTURE', 'rsm:SupplyChainTradeTransaction', 'Missing rsm:SupplyChainTradeTransaction element.');
      return { valid: false, checkedRulesCount: checks.length, errors, warnings, checks, summary };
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

    // Profile Guideline ID (BT-24)
    const guidelineId = pathText(root, [
      'ExchangedDocumentContext',
      'GuidelineSpecifiedDocumentContextParameter',
      'ID'
    ]);
    summary.guidelineId = guidelineId;
    if (guidelineId === XRECHNUNG_3_0_GUIDELINE_ID) {
      summary.profile = 'XRECHNUNG_3_0';
      summary.profileLabel = 'XRechnung 3.0.2 (DE)';
      addCheck('PASS', 'BR-01', 'BT-24', 'Detected XRechnung 3.0.2 guideline URN.');
    } else if (guidelineId === ZUGFERD_EN16931_GUIDELINE_ID) {
      summary.profile = 'ZUGFERD_2_3_EN16931';
      summary.profileLabel = 'ZUGFeRD 2.3 / Factur-X EN 16931';
      addCheck('PASS', 'BR-01', 'BT-24', 'Detected ZUGFeRD 2.3 / Factur-X EN 16931 guideline URN.');
    } else {
      addCheck('ERROR', 'BR-01', 'BT-24', 'Unrecognized Guideline ID "' + guidelineId + '". Expected XRechnung 3.0 or ZUGFeRD/Factur-X EN 16931.');
    }

    // ExchangedDocument (BT-1, BT-2, BT-3)
    const exDoc = childByLocal(root, 'ExchangedDocument');
    const invoiceId = pathText(exDoc, ['ID']);
    const typeCode = pathText(exDoc, ['TypeCode']);
    const issueDateRaw = pathText(exDoc, ['IssueDateTime', 'DateTimeString']);

    summary.invoiceNumber = invoiceId;
    summary.typeCode = typeCode;
    summary.typeLabel = typeCode === '381'
      ? 'Credit Note (381)'
      : typeCode === '380'
        ? 'Commercial Invoice (380)'
        : typeCode ? 'TypeCode ' + typeCode : 'Missing';
    summary.issueDate = /^\d{8}$/.test(issueDateRaw)
      ? issueDateRaw.slice(0, 4) + '-' + issueDateRaw.slice(4, 6) + '-' + issueDateRaw.slice(6, 8)
      : issueDateRaw;

    if (!invoiceId) {
      addCheck('ERROR', 'BR-02', 'BT-1', 'Missing Invoice/Credit Note identifier (rsm:ExchangedDocument/ram:ID).');
    } else {
      addCheck('PASS', 'BR-02', 'BT-1', 'Document identifier present: ' + invoiceId);
    }

    if (!ALLOWED_TYPE_CODES.has(typeCode)) {
      addCheck('ERROR', 'BR-04', 'BT-3', 'Invalid TypeCode "' + typeCode + '". Expected 380 (Invoice) or 381 (Credit Note).');
    } else {
      addCheck('PASS', 'BR-04', 'BT-3', 'Valid EN 16931 TypeCode: ' + summary.typeLabel + '.');
    }

    if (!/^\d{8}$/.test(issueDateRaw)) {
      addCheck('ERROR', 'BR-03', 'BT-2', 'IssueDateTime must use YYYYMMDD format="102" (got "' + issueDateRaw + '").');
    } else {
      addCheck('PASS', 'BR-03', 'BT-2', 'Issue date verified (format="102"): ' + summary.issueDate);
    }

    const lineItems = childrenByLocal(tx, 'IncludedSupplyChainTradeLineItem');
    const agreement = childByLocal(tx, 'ApplicableHeaderTradeAgreement');
    const settlement = childByLocal(tx, 'ApplicableHeaderTradeSettlement');
    summary.lineCount = lineItems.length;

    if (lineItems.length === 0) {
      addCheck('ERROR', 'BR-16', 'BG-25', 'Invoice must contain at least one IncludedSupplyChainTradeLineItem.');
    }

    // Currency (BT-5)
    const currency = pathText(settlement, ['InvoiceCurrencyCode']).toUpperCase();
    summary.currency = currency || 'EUR';
    if (!ISO_4217_CURRENCIES.has(currency)) {
      addCheck('ERROR', 'BR-05', 'BT-5', 'Invalid ISO 4217 InvoiceCurrencyCode "' + currency + '".');
    } else {
      addCheck('PASS', 'BR-05', 'BT-5', 'ISO 4217 currency verified: ' + currency);
    }

    // BuyerReference / Leitweg-ID (BT-10 · BR-DE-15)
    const buyerRef = pathText(agreement, ['BuyerReference']);
    summary.buyerReference = buyerRef;
    if (buyerRef) {
      if (/^\d{2,12}-/.test(buyerRef)) {
        if (isValidLeitwegId(buyerRef)) {
          summary.leitwegStatus = 'Valid Leitweg-ID (ISO 7064 Mod 97-10)';
          addCheck('PASS', 'BR-DE-15-LEITWEG', 'BT-10', 'BuyerReference "' + buyerRef + '" passes KoSIT Leitweg-ID ISO 7064 Mod 97-10 checksum.');
        } else {
          summary.leitwegStatus = 'Invalid Leitweg-ID checksum';
          addCheck('ERROR', 'BR-DE-15-LEITWEG', 'BT-10', 'BuyerReference "' + buyerRef + '" fails KoSIT Leitweg-ID ISO 7064 Mod 97-10 checksum.');
        }
      } else {
        summary.leitwegStatus = 'B2B Buyer Reference';
        addCheck('PASS', 'BR-DE-15', 'BT-10', 'BuyerReference present: "' + buyerRef + '".');
      }
    } else if (summary.profile === 'XRECHNUNG_3_0') {
      summary.leitwegStatus = 'Missing (Mandatory for XRechnung)';
      addCheck('ERROR', 'BR-DE-15', 'BT-10', 'XRechnung 3.0 requires ram:BuyerReference (BT-10 / Leitweg-ID).');
    } else {
      summary.leitwegStatus = 'Optional in ZUGFeRD';
    }

    // Seller & Buyer Parties
    const seller = childByLocal(agreement, 'SellerTradeParty');
    const buyer = childByLocal(agreement, 'BuyerTradeParty');
    summary.sellerName = pathText(seller, ['Name']);
    summary.buyerName = pathText(buyer, ['Name']);
    summary.sellerCountry = pathText(seller, ['PostalTradeAddress', 'CountryID']).toUpperCase();
    summary.buyerCountry = pathText(buyer, ['PostalTradeAddress', 'CountryID']).toUpperCase();

    if (!summary.sellerName) {
      addCheck('ERROR', 'BR-06', 'BT-27', 'Missing Seller name (ram:SellerTradeParty/ram:Name).');
    }
    if (!summary.buyerName) {
      addCheck('ERROR', 'BR-07', 'BT-44', 'Missing Buyer name (ram:BuyerTradeParty/ram:Name).');
    }
    if (!ISO_3166_ALPHA2.has(summary.sellerCountry)) {
      addCheck('ERROR', 'BR-09', 'BT-40', 'Invalid Seller CountryID "' + summary.sellerCountry + '".');
    }
    if (!ISO_3166_ALPHA2.has(summary.buyerCountry)) {
      addCheck('ERROR', 'BR-11', 'BT-55', 'Invalid Buyer CountryID "' + summary.buyerCountry + '".');
    }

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

    summary.sellerVatId = readVatId(seller);
    summary.buyerVatId = readVatId(buyer);

    if (summary.sellerVatId) {
      const sellerVatRes = validateEuVatFormat(summary.sellerVatId);
      summary.sellerVatValid = sellerVatRes.formatValid;
      if (!sellerVatRes.formatValid) {
        addCheck('ERROR', 'BR-CO-09', 'BT-31', 'Seller VAT ID "' + summary.sellerVatId + '" is invalid: ' + sellerVatRes.reason);
      } else {
        addCheck('PASS', 'BR-CO-09', 'BT-31', 'Seller VAT ID verified (' + sellerVatRes.normalized + ').');
      }
    } else {
      addCheck('WARNING', 'BR-S-02', 'BT-31', 'Seller VAT ID (schemeID="VA") not present; verify German Steuernummer (schemeID="FC") is provided.');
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

    // XRechnung 3.0 specific Seller Contact (BG-6) & Electronic Addresses (BT-34, BT-49)
    if (summary.profile === 'XRECHNUNG_3_0') {
      const contactName = pathText(seller, ['DefinedTradeContact', 'PersonName']);
      const contactPhone = pathText(seller, ['DefinedTradeContact', 'TelephoneUniversalCommunication', 'CompleteNumber']);
      const contactEmail = pathText(seller, ['DefinedTradeContact', 'EmailURIUniversalCommunication', 'URIID']);
      if (!contactName || !contactPhone || !contactEmail) {
        addCheck('ERROR', 'BR-DE-2', 'BG-6', 'XRechnung requires Seller Contact (PersonName, Phone, Email).');
      } else {
        addCheck('PASS', 'BR-DE-2', 'BG-6', 'Seller Contact (BG-6) complete.');
      }

      const sellerUri = pathNode(seller, ['URIUniversalCommunication', 'URIID']);
      const buyerUri = pathNode(buyer, ['URIUniversalCommunication', 'URIID']);
      if (!sellerUri || !String(sellerUri.text || '').trim() || !sellerUri.attrs.schemeID) {
        addCheck('ERROR', 'PEPPOL-EN16931-R020', 'BT-34', 'XRechnung 3.0 requires Seller Electronic Address (BT-34 + schemeID).');
      }
      if (!buyerUri || !String(buyerUri.text || '').trim() || !buyerUri.attrs.schemeID) {
        addCheck('ERROR', 'PEPPOL-EN16931-R010', 'BT-49', 'XRechnung 3.0 requires Buyer Electronic Address (BT-49 + schemeID).');
      }
    }

    // SEPA / Payment Means (BG-16 · BR-DE-19)
    const payMeans = childByLocal(settlement, 'SpecifiedTradeSettlementPaymentMeans');
    const payType = pathText(payMeans, ['TypeCode']);
    const iban = pathText(payMeans, ['PayeePartyCreditorFinancialAccount', 'IBANID']);
    summary.paymentTypeCode = payType;
    summary.iban = iban;

    if (iban) {
      const ibanOk = isValidIban(iban);
      summary.ibanValid = ibanOk;
      if (!ibanOk) {
        addCheck('ERROR', 'BR-DE-19', 'BT-84', 'IBAN "' + iban + '" fails ISO 13616 Mod-97 checksum.');
      } else {
        addCheck('PASS', 'BR-DE-19', 'BT-84', 'SEPA IBAN passes ISO 13616 Mod-97 checksum.');
      }
    } else if (summary.profile === 'XRECHNUNG_3_0' && (payType === '58' || payType === '30')) {
      addCheck('ERROR', 'BR-DE-19', 'BT-84', 'SEPA/Credit Transfer (TypeCode ' + payType + ') requires a valid IBAN (BT-84).');
    }

    // Credit Note Preceding Invoice Reference (BG-3 · BT-25 / BT-26)
    const precedingDoc = childByLocal(settlement, 'InvoiceReferencedDocument');
    if (precedingDoc) {
      summary.precedingInvoiceNumber = pathText(precedingDoc, ['IssuerAssignedID']);
      const refDateRaw = pathText(precedingDoc, ['FormattedIssueDateTime', 'DateTimeString']);
      summary.precedingInvoiceDate = /^\d{8}$/.test(refDateRaw)
        ? refDateRaw.slice(0, 4) + '-' + refDateRaw.slice(4, 6) + '-' + refDateRaw.slice(6, 8)
        : refDateRaw;
    }
    if (typeCode === '381') {
      if (!summary.precedingInvoiceNumber) {
        addCheck('WARNING', 'BR-CN-REF', 'BT-25', 'Credit Note (TypeCode 381) should reference the preceding invoice (ram:InvoiceReferencedDocument/ram:IssuerAssignedID).');
      } else {
        addCheck('PASS', 'BR-55', 'BT-25', 'Credit Note 381 references preceding invoice ' + summary.precedingInvoiceNumber + (summary.precedingInvoiceDate ? ' (' + summary.precedingInvoiceDate + ')' : '') + '.');
      }
    }

    // Cent-Exact Line Item Summation
    let sumLineCents = 0;
    for (let i = 0; i < lineItems.length; i++) {
      const li = lineItems[i];
      const lineTotalRaw = pathText(li, [
        'SpecifiedLineTradeSettlement',
        'SpecifiedTradeSettlementLineMonetarySummation',
        'LineTotalAmount'
      ]);
      try {
        sumLineCents += toCents(lineTotalRaw);
      } catch (_err) {
        addCheck('ERROR', 'BR-LINE-NUM', 'BG-25[' + i + ']', 'Invalid LineTotalAmount "' + lineTotalRaw + '".');
      }
    }

    // Document Allowances & Charges (BG-20 / BG-21)
    const docAcs = childrenByLocal(settlement, 'SpecifiedTradeAllowanceCharge');
    let sumAllowances = 0;
    let sumCharges = 0;
    for (let i = 0; i < docAcs.length; i++) {
      const ac = docAcs[i];
      const ind = pathText(ac, ['ChargeIndicator', 'Indicator']).toLowerCase();
      const amtRaw = pathText(ac, ['ActualAmount']) || '0';
      try {
        const amt = toCents(amtRaw);
        if (ind === 'true') sumCharges += amt;
        else sumAllowances += amt;
      } catch (_err) {
        addCheck('ERROR', 'BR-AC-NUM', 'BG-20/21[' + i + ']', 'Invalid Allowance/Charge ActualAmount "' + amtRaw + '".');
      }
    }

    // Tax Breakdowns (BG-23) + Reverse Charge (AE) / Intra-Community (K) checks
    const taxNodes = childrenByLocal(settlement, 'ApplicableTradeTax');
    if (taxNodes.length === 0) {
      addCheck('ERROR', 'BR-CO-18', 'BG-23', 'Missing ram:ApplicableTradeTax VAT breakdown.');
    }

    let sumTaxCalc = 0;
    let sumTaxBasis = 0;
    const categorySummary = [];

    for (let i = 0; i < taxNodes.length; i++) {
      const tn = taxNodes[i];
      const cat = pathText(tn, ['CategoryCode']).toUpperCase();
      const rateStr = pathText(tn, ['RateApplicablePercent']) || '0';
      const rate = Number(rateStr.replace(',', '.'));
      const exReason = pathText(tn, ['ExemptionReason']);
      const exCode = pathText(tn, ['ExemptionReasonCode']);

      if (!ALLOWED_VAT_CATEGORIES.has(cat)) {
        addCheck('ERROR', 'BR-CO-04', 'BG-23[' + i + ']', 'Invalid VAT CategoryCode "' + cat + '".');
      }

      let calc = 0;
      let basis = 0;
      try {
        calc = toCents(pathText(tn, ['CalculatedAmount']) || '0');
        basis = toCents(pathText(tn, ['BasisAmount']) || '0');
      } catch (_err) {
        addCheck('ERROR', 'BR-TAX-NUM', 'BG-23[' + i + ']', 'Invalid numeric value in VAT breakdown.');
      }

      const expectedCalc = computeVatCents(basis, Number.isFinite(rate) ? rate : 0);
      if (calc !== expectedCalc) {
        addCheck('ERROR', 'BR-CO-17', 'BG-23[' + i + ']', 'VAT CalculatedAmount (' + centsToDecimal(calc) + ') != round2(Basis ' + centsToDecimal(basis) + ' * ' + rate + '%) (' + centsToDecimal(expectedCalc) + ').');
      } else {
        addCheck('PASS', 'BR-CO-17', 'BG-23[' + i + ']', 'VAT bucket ' + cat + ' @ ' + (Number.isFinite(rate) ? rate.toFixed(2) : '0.00') + '% verified (basis ' + centsToDecimal(basis) + ' -> tax ' + centsToDecimal(calc) + ').');
      }

      categorySummary.push(cat + ' (' + (Number.isFinite(rate) ? rate.toFixed(2) : '0.00') + '%)');

      if (cat === 'AE') {
        summary.reverseChargeDetected = true;
        if (rate !== 0 || calc !== 0) {
          addCheck('ERROR', 'BR-AE-05', 'BG-23[' + i + ']', 'Reverse Charge (AE) must have 0% rate and 0.00 VAT.');
        }
        if (!summary.sellerVatId || !summary.buyerVatId) {
          addCheck('ERROR', 'BR-AE-02', 'BT-48', 'Reverse Charge (AE) requires BOTH Seller VAT ID (BT-31) and Buyer VAT ID (BT-48).');
        } else {
          addCheck('PASS', 'BR-AE-02', 'BT-48', 'Reverse Charge (AE) cross-border Seller + Buyer VAT IDs verified.');
        }
        if (!exReason && !exCode) {
          addCheck('ERROR', 'BR-AE-10', 'BT-120', 'Reverse Charge (AE) requires VAT exemption reason (BT-120 or BT-121).');
        }
      } else if (cat === 'K') {
        summary.reverseChargeDetected = true;
        if (rate !== 0 || calc !== 0) {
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
          addCheck('ERROR', 'BR-IC-11', 'BT-55', 'Intra-Community supply (K) requires two distinct EU member states.');
        }
        if (!exReason && !exCode) {
          addCheck('ERROR', 'BR-IC-10', 'BT-120', 'Intra-Community supply (K) requires VAT exemption reason (BT-120 or BT-121).');
        }
      } else if (cat === 'E' || cat === 'G') {
        if (rate !== 0 || calc !== 0) {
          addCheck('ERROR', 'BR-' + cat + '-05', 'BG-23[' + i + ']', 'Category ' + cat + ' must have 0% rate and 0.00 VAT.');
        }
        if (!exReason && !exCode) {
          addCheck('ERROR', 'BR-' + cat + '-10', 'BT-120', 'Category ' + cat + ' requires VAT exemption reason.');
        }
      }

      sumTaxCalc += calc;
      sumTaxBasis += basis;
    }

    summary.taxCategories = categorySummary;

    // Header Monetary Summation (BG-22: BT-106..BT-115)
    const summation = childByLocal(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    function parseMoney(localTag, required) {
      const raw = pathText(summation, [localTag]);
      if (!raw) {
        if (required) addCheck('ERROR', 'BR-SUM-MISSING', localTag, 'Missing mandatory monetary field ram:' + localTag + '.');
        return 0;
      }
      try {
        return toCents(raw);
      } catch (_err) {
        addCheck('ERROR', 'BR-SUM-NUM', localTag, 'Invalid decimal amount "' + raw + '" in ram:' + localTag + '.');
        return 0;
      }
    }

    const bt106 = parseMoney('LineTotalAmount', true);
    const bt107 = parseMoney('AllowanceTotalAmount', false);
    const bt108 = parseMoney('ChargeTotalAmount', false);
    const bt109 = parseMoney('TaxBasisTotalAmount', true);
    const bt110 = parseMoney('TaxTotalAmount', true);
    const bt112 = parseMoney('GrandTotalAmount', true);
    const bt113 = parseMoney('TotalPrepaidAmount', false);
    const bt114 = parseMoney('RoundingAmount', false);
    const bt115 = parseMoney('DuePayableAmount', true);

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

    return {
      valid: errors.length === 0,
      checkedRulesCount: checks.length,
      errors,
      warnings,
      checks,
      summary
    };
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

  function renderInspectionResult(doc, result) {
    const banner = doc.getElementById('inspector-verdict');
    const summaryEl = doc.getElementById('inspector-summary');
    const tbody = doc.getElementById('inspector-diagnostics-body');
    if (!banner || !summaryEl || !tbody) return;

    banner.className = 'verdict-banner ' + (result.valid ? 'verdict-pass' : 'verdict-fail');
    const mainWrap = createEl(doc, 'div', 'verdict-main');
    mainWrap.append(
      createEl(
        doc,
        'span',
        'badge ' + (result.valid ? 'badge-pass' : 'badge-fail'),
        result.valid ? 'VALID EN 16931' : 'FAILED (' + result.errors.length + ' ERROR' + (result.errors.length === 1 ? '' : 'S') + ')'
      ),
      createEl(
        doc,
        'span',
        'verdict-title',
        result.valid
          ? result.summary.profileLabel + ' — ' + (result.summary.invoiceNumber || 'Document') + ' passed all cent-exact & rule checks'
          : 'Detected ' + result.errors.length + ' compliance error(s) in XML payload'
      )
    );

    const metricsWrap = createEl(doc, 'div', 'verdict-metrics tabular');
    metricsWrap.append(
      createEl(doc, 'span', '', 'Checks: ' + result.checkedRulesCount),
      createEl(doc, 'span', '', 'Errors: ' + result.errors.length),
      createEl(doc, 'span', '', 'Warnings: ' + result.warnings.length)
    );
    banner.replaceChildren(mainWrap, metricsWrap);

    const s = result.summary;
    const docDetail = s.precedingInvoiceNumber
      ? 'Ref BT-25: ' + s.precedingInvoiceNumber + (s.precedingInvoiceDate ? ' (' + s.precedingInvoiceDate + ')' : '')
      : 'Issued ' + (s.issueDate || '—') + ' · ' + s.lineCount + ' line(s)';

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
      renderSummaryCard(doc, 'EN 16931 Profile (BT-24)', s.profileLabel, s.guidelineId || 'Missing Guideline ID'),
      renderSummaryCard(doc, 'BuyerRef / Leitweg-ID (BT-10)', s.buyerReference || 'Missing', s.leitwegStatus),
      renderSummaryCard(doc, 'Cross-Border & EU VAT IDs', vatValue, vatDetail),
      renderSummaryCard(doc, 'Tax Categories (BG-23)', s.taxCategories.length > 0 ? s.taxCategories.join(', ') : 'None detected', 'Seller: ' + (s.sellerName || '—') + ' | Buyer: ' + (s.buyerName || '—')),
      renderSummaryCard(doc, 'Cent-Exact Totals & IBAN', totalsValue, totalsDetail + ' | ' + ibanDetail)
    );

    const rows = result.checks.map(function (chk) {
      const tr = createEl(doc, 'tr');
      const tdSev = createEl(doc, 'td');
      const sevClass = chk.severity === 'ERROR'
        ? 'badge badge-fail'
        : chk.severity === 'WARNING'
          ? 'badge badge-warn'
          : 'badge badge-pass';
      tdSev.append(createEl(doc, 'span', sevClass, chk.severity));
      tr.append(
        tdSev,
        createEl(doc, 'td', 'cell-code', chk.code),
        createEl(doc, 'td', 'cell-code', chk.field),
        createEl(doc, 'td', '', chk.message)
      );
      return tr;
    });
    tbody.replaceChildren(...rows);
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
    const btnSample381 = doc.getElementById('btn-sample-381');
    const btnValidate = doc.getElementById('btn-validate-xml');
    const btnClear = doc.getElementById('btn-clear-xml');
    const fileInput = doc.getElementById('xml-file-input');

    if (!textarea || !btnSample380 || !btnSample381 || !btnValidate) return;

    function updateByteCount() {
      if (!sizeLabel) return;
      const bytes = new TextEncoder().encode(textarea.value).length;
      sizeLabel.textContent = bytes.toLocaleString('en-US') + ' bytes · Local browser memory only (0 network requests)';
    }

    function runInspection() {
      updateByteCount();
      const res = inspectCiiXml(textarea.value);
      renderInspectionResult(doc, res);
    }

    btnSample380.addEventListener('click', function () {
      textarea.value = SAMPLE_INVOICE_380_XML;
      runInspection();
    });

    btnSample381.addEventListener('click', function () {
      textarea.value = SAMPLE_CREDIT_NOTE_381_XML;
      runInspection();
    });

    btnValidate.addEventListener('click', runInspection);

    if (btnClear) {
      btnClear.addEventListener('click', function () {
        textarea.value = '';
        runInspection();
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          textarea.value = String(reader.result || '');
          runInspection();
        };
        reader.readAsText(file, 'utf-8');
        fileInput.value = '';
      });
    }

    textarea.addEventListener('input', updateByteCount);

    // Preload Sample 380 immediately so visitors can inspect real output on first paint
    textarea.value = SAMPLE_INVOICE_380_XML;
    runInspection();
  }

  function initSite(doc) {
    initNavToggle(doc);
    initInspector(doc);
  }

  return {
    XRECHNUNG_3_0_GUIDELINE_ID,
    ZUGFERD_EN16931_GUIDELINE_ID,
    SAMPLE_INVOICE_380_XML,
    SAMPLE_CREDIT_NOTE_381_XML,
    toCents,
    centsToDecimal,
    computeVatCents,
    isValidIban,
    isValidLeitwegId,
    validateEuVatFormat,
    inspectCiiXml,
    initSite
  };
});
