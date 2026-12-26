/**
 * Canonical EN 16931-1 / UN/CEFACT CII D16B Domain Model
 * Covers BT-1 through BT-157 for XRechnung 3.0.2 and ZUGFeRD 2.3 / Factur-X (EN 16931 profile).
 */

export type EinvoiceProfile = 'XRECHNUNG_3_0' | 'ZUGFERD_2_3_EN16931';

export type InvoiceTypeCode = '380' | '381' | '384' | '389';

export type VatCategoryCode = 'S' | 'AE' | 'K' | 'E' | 'Z' | 'G' | 'O';

export type PaymentMeansCode = '58' | '30' | '48' | '59' | '42' | '10';

export type InvoiceLanguage = 'de' | 'fr' | 'en';

export type ChartOfAccounts = 'SKR03' | 'SKR04';

export type PlanTier = 'free' | 'starter' | 'growth';

export type TaxRegime =
  | 'DOMESTIC'
  | 'REVERSE_CHARGE'
  | 'INTRA_COMMUNITY'
  | 'EXEMPT'
  | 'EXPORT';

export interface PostalAddress {
  /** BT-35 / BT-50 */
  line1: string;
  /** BT-36 / BT-51 */
  line2?: string;
  /** BT-37 / BT-52 */
  city: string;
  /** BT-38 / BT-53 */
  postalCode: string;
  /** BT-39 / BT-54 */
  subdivision?: string;
  /** BT-40 / BT-55 (ISO 3166-1 alpha-2) */
  countryCode: string;
}

export interface TradeContact {
  /** BT-41 / BT-56 */
  name: string;
  /** BT-42 / BT-57 */
  phone: string;
  /** BT-43 / BT-58 */
  email: string;
}

export interface ElectronicAddress {
  /** BT-34-1 / BT-49-1 (EAS scheme e.g. 'EM' for email, '0204' for Leitweg-ID) */
  schemeId: string;
  /** BT-34 / BT-49 */
  value: string;
}

export interface SellerParty {
  /** BT-29 */
  sellerId?: string;
  /** BT-27 */
  name: string;
  /** BT-28 */
  tradingName?: string;
  /** BT-30 (e.g. HRB 12345 B / Amtsgericht Charlottenburg or SIRET) */
  legalRegistrationId?: string;
  /** BT-31 (EU VAT ID, e.g. DE123456789) */
  vatId?: string;
  /** BT-32 (German Steuernummer, e.g. 30/123/45678) */
  taxRegistrationId?: string;
  /** BT-33 (Legal form / Geschäftsführer / Kleinunternehmer info) */
  additionalLegalInfo?: string;
  /** BG-5 */
  address: PostalAddress;
  /** BG-6 (Mandatory for XRechnung BR-DE-2) */
  contact: TradeContact;
  /** BT-34 (Mandatory for XRechnung 3.0) */
  electronicAddress: ElectronicAddress;
}

export interface BuyerParty {
  /** BT-46 */
  buyerId?: string;
  /** BT-44 */
  name: string;
  /** BT-45 */
  tradingName?: string;
  /** BT-47 */
  legalRegistrationId?: string;
  /** BT-48 (EU VAT ID, required for Reverse Charge AE and Intra-Community K) */
  vatId?: string;
  /** BG-8 */
  address: PostalAddress;
  /** BG-9 */
  contact?: TradeContact;
  /** BT-49 (Mandatory for XRechnung 3.0) */
  electronicAddress?: ElectronicAddress;
}

export interface PaymentMeans {
  /** BT-81 (58 = SEPA Credit Transfer, 30 = Credit Transfer, 48 = Card, 59 = SEPA Direct Debit) */
  typeCode: PaymentMeansCode;
  /** BT-82 */
  information?: string;
  /** BT-83 (Verwendungszweck / Payment Reference) */
  paymentReference?: string;
  /** BT-84 (SEPA IBAN) */
  iban?: string;
  /** BT-85 */
  accountName?: string;
  /** BT-86 (BIC/SWIFT) */
  bic?: string;
}

export interface AllowanceCharge {
  /** false = allowance/discount (BG-20/BG-27), true = charge/shipping (BG-21/BG-28) */
  isCharge: boolean;
  /** Exact amount in minor units (cents), always >= 0 */
  amountCents: number;
  /** BT-98 / BT-105 / BT-140 / BT-145 */
  reasonCode?: string;
  /** BT-97 / BT-104 / BT-139 / BT-144 */
  reason: string;
  /** Document-level tax category (BT-95 / BT-102) */
  vatCategoryCode?: VatCategoryCode;
  /** Document-level tax rate percentage (BT-96 / BT-103) */
  vatRatePercent?: number;
}

export interface InvoiceLine {
  /** BT-126 */
  id: string;
  /** BT-127 */
  note?: string;
  /** BT-153 */
  name: string;
  /** BT-154 */
  description?: string;
  /** BT-155 (SKU) */
  sellerItemId?: string;
  /** BT-156 */
  buyerItemId?: string;
  /** BT-157 (GTIN / EAN) */
  globalId?: {
    schemeId: string;
    value: string;
  };
  /** BT-129 */
  quantity: number;
  /** BT-130 (UN/ECE Rec 20 e.g. H87, C62, HUR, DAY) */
  unitCode: string;
  /**
   * BT-146 Net unit price in decimal string or number (supports up to 4 decimals for exact EN 16931 reconciliation)
   * Note: must be >= 0 per BR-27.
   */
  netUnitPrice: number;
  /** BT-148 Optional gross list unit price */
  grossUnitPrice?: number;
  /** BT-147 Optional unit price discount */
  unitPriceDiscount?: number;
  /** BT-149 Basis quantity for price (default 1) */
  priceBasisQuantity?: number;
  /** BG-27 / BG-28 Line-level allowances & charges */
  allowancesCharges?: AllowanceCharge[];
  /** BT-131 Exact line net total in cents */
  lineTotalCents: number;
  /** BT-151 */
  vatCategoryCode: VatCategoryCode;
  /** BT-152 (0 for AE/K/E/Z/G; omitted for O) */
  vatRatePercent: number;
  /** BG-26 Optional line billing period */
  periodStartDate?: string;
  periodEndDate?: string;
}

export interface TaxBreakdown {
  /** BT-118 */
  categoryCode: VatCategoryCode;
  /** BT-119 */
  ratePercent: number;
  /** BT-116 Taxable base in cents */
  basisCents: number;
  /** BT-117 Calculated VAT amount in cents */
  taxCents: number;
  /** BT-120 */
  exemptionReason?: string;
  /** BT-121 (e.g. VATEX-EU-AE, VATEX-EU-IC, VATEX-EU-G, VATEX-EU-132) */
  exemptionReasonCode?: string;
}

export interface MonetaryTotals {
  /** BT-106 Sum of invoice line net amounts */
  lineTotalCents: number;
  /** BT-107 Sum of document-level allowances */
  allowanceTotalCents: number;
  /** BT-108 Sum of document-level charges */
  chargeTotalCents: number;
  /** BT-109 TaxBasis = BT-106 - BT-107 + BT-108 */
  taxBasisTotalCents: number;
  /** BT-110 Sum of VAT breakdown amounts */
  taxTotalCents: number;
  /** BT-112 GrandTotal = BT-109 + BT-110 */
  grandTotalCents: number;
  /** BT-113 Paid amount */
  prepaidCents: number;
  /** BT-114 Rounding amount (normally 0) */
  roundingCents: number;
  /** BT-115 DuePayable = BT-112 - BT-113 + BT-114 */
  duePayableCents: number;
}

export interface PrecedingInvoiceRef {
  /** BT-25 Original invoice number (used in Credit Note 381) */
  invoiceNumber: string;
  /** BT-26 Original issue date (YYYY-MM-DD) */
  issueDate?: string;
}

export interface InvoiceNote {
  /** BT-21 Optional UNTDID 4451 subject code (e.g. AAI, REG, PMD) */
  subjectCode?: string;
  /** BT-22 */
  content: string;
}

export interface InvoiceDocument {
  /** BT-1 Unique gapless sequential document number */
  invoiceNumber: string;
  /** BT-2 Issue date YYYY-MM-DD */
  issueDate: string;
  /** BT-3 Document type code: 380 Invoice, 381 Credit Note */
  typeCode: InvoiceTypeCode;
  /** BT-5 Currency code (ISO 4217 e.g. EUR) */
  currencyCode: string;
  /** BT-9 Due date YYYY-MM-DD */
  dueDate?: string;
  /** BT-10 Buyer Reference / German Leitweg-ID (mandatory in XRechnung) */
  buyerReference: string;
  /** BT-12 Contract reference */
  contractReference?: string;
  /** BT-13 Purchase Order / Shopify Order Name (e.g. #1042) */
  orderReference?: string;
  /** BT-20 Payment terms narrative */
  paymentTermsDescription?: string;
  /** BT-72 Delivery / performance date YYYY-MM-DD (required by German § 14 UStG) */
  deliveryDate: string;
  /** BG-14 Invoice period */
  billingPeriodStart?: string;
  billingPeriodEnd?: string;
  /** BG-1 Notes */
  notes?: InvoiceNote[];
  /** BG-3 Preceding invoice reference(s) for Credit Notes (381) */
  precedingInvoices?: PrecedingInvoiceRef[];
  /** BG-4 Seller */
  seller: SellerParty;
  /** BG-7 Buyer */
  buyer: BuyerParty;
  /** BG-16 Payment means */
  paymentMeans: PaymentMeans;
  /** BG-25 Invoice lines */
  lines: InvoiceLine[];
  /** BG-20 Document-level allowances */
  documentAllowances?: AllowanceCharge[];
  /** BG-21 Document-level charges (e.g. shipping) */
  documentCharges?: AllowanceCharge[];
  /** BG-23 Tax breakdowns */
  taxBreakdowns: TaxBreakdown[];
  /** BG-22 Monetary summation */
  totals: MonetaryTotals;
  /** Presentation language for hybrid PDF/A-3 */
  language: InvoiceLanguage;
  /** Classified EU VAT regime */
  taxRegime: TaxRegime;
  /** Optional GoBD verification hash for PDF footer */
  gobdHash?: string;
}

export interface ValidationIssue {
  code: string;
  severity: 'ERROR' | 'WARNING';
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  profile: EinvoiceProfile;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  checkedRulesCount: number;
}

export interface ShopSettings {
  shopDomain: string;
  accessToken?: string;
  plan: PlanTier;
  isDevStore: boolean;
  billingSubscriptionId?: string;
  billingStatus?: string;
  seller: SellerParty;
  iban: string;
  bic: string;
  accountName: string;
  invoicePrefix: string;
  creditNotePrefix: string;
  defaultLanguage: InvoiceLanguage;
  chartOfAccounts: ChartOfAccounts;
  datevConsultantNumber: number;
  datevClientNumber: number;
  defaultPaymentTermsDays: number;
  isSmallBusinessExempt: boolean; // German § 19 UStG Kleinunternehmer
  issueOnOrderCreate: boolean;
  installedAt: string;
  uninstalledAt?: string | null;
}

export interface ShopifyMoneySet {
  shop_money?: {
    amount: string;
    currency_code: string;
  };
}

export interface ShopifyTaxLine {
  title: string;
  price: string;
  rate: number;
}

export interface ShopifyAddress {
  first_name?: string;
  last_name?: string;
  name?: string;
  company?: string;
  address1?: string;
  address2?: string;
  city?: string;
  zip?: string;
  province?: string;
  province_code?: string;
  country?: string;
  country_code?: string;
  phone?: string;
}

export interface ShopifyLineItem {
  id: number | string;
  title: string;
  variant_title?: string;
  sku?: string;
  quantity: number;
  price: string;
  total_discount?: string;
  discount_allocations?: Array<{ amount: string }>;
  taxable?: boolean;
  tax_lines?: ShopifyTaxLine[];
}

export interface ShopifyShippingLine {
  id?: number | string;
  title: string;
  price: string;
  discounted_price?: string;
  tax_lines?: ShopifyTaxLine[];
}

export interface ShopifyOrderPayload {
  id: number | string;
  name: string;
  order_number?: number;
  created_at: string;
  processed_at?: string;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  test?: boolean;
  financial_status?: string;
  currency: string;
  taxes_included?: boolean;
  total_discounts?: string;
  subtotal_price?: string;
  total_tax?: string;
  total_price: string;
  email?: string;
  contact_email?: string;
  note?: string;
  note_attributes?: Array<{ name: string; value: string }>;
  customer?: {
    id?: number | string;
    email?: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    tax_exempt?: boolean;
    note?: string;
  };
  billing_address?: ShopifyAddress;
  shipping_address?: ShopifyAddress;
  line_items: ShopifyLineItem[];
  shipping_lines?: ShopifyShippingLine[];
  tax_lines?: ShopifyTaxLine[];
}

export interface ShopifyRefundLineItem {
  id?: number | string;
  line_item_id: number | string;
  quantity: number;
  subtotal: number | string;
  total_tax: number | string;
  line_item?: ShopifyLineItem;
}

export interface ShopifyRefundPayload {
  id: number | string;
  order_id: number | string;
  created_at: string;
  note?: string;
  refund_line_items?: ShopifyRefundLineItem[];
  order_adjustments?: Array<{
    id?: number | string;
    amount: string;
    tax_amount: string;
    kind: string;
    reason?: string;
  }>;
  transactions?: Array<{
    id?: number | string;
    amount: string;
    currency: string;
    kind: string;
    status: string;
  }>;
}
