import type { PlanTier, ShopSettings } from '../types/invoice.js';
import type { MonthlyUsageSummary } from '../compliance/ledger.js';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  priceUsdMonthly: number;
  monthlyValidDocLimit: number | null; // null = unlimited
  datevExportEnabled: boolean;
  multiLanguagePdf: boolean;
  autoCreditNotes: boolean;
  viesReverseCharge: boolean;
  countsCancelledOrDrafts: false;
  trialDays: number;
  tagline: string;
}

/**
 * EUFlow E-Invoice Transparent Zero-Gouging Plans (Shopify Billing API — 0% Revenue Share up to $1M)
 */
export const PLAN_DEFINITIONS: Record<PlanTier, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'EUFlow Free / Dev Sandbox',
    priceUsdMonthly: 0,
    monthlyValidDocLimit: 25,
    datevExportEnabled: false,
    multiLanguagePdf: true,
    autoCreditNotes: true,
    viesReverseCharge: true,
    countsCancelledOrDrafts: false,
    trialDays: 0,
    tagline: '25 valid EN 16931 invoices/month (unlimited on Shopify Dev stores). Cancelled & draft orders NEVER count.',
  },
  starter: {
    id: 'starter',
    name: 'EUFlow Starter EU',
    priceUsdMonthly: 14,
    monthlyValidDocLimit: 300,
    datevExportEnabled: false,
    multiLanguagePdf: true,
    autoCreditNotes: true,
    viesReverseCharge: true,
    countsCancelledOrDrafts: false,
    trialDays: 7,
    tagline: '$14/month flat — up to 300 valid EN 16931 docs/month. XRechnung, ZUGFeRD 2.3, VIES & Auto Credit Notes 381.',
  },
  growth: {
    id: 'growth',
    name: 'EUFlow Growth Flat',
    priceUsdMonthly: 29,
    monthlyValidDocLimit: null,
    datevExportEnabled: true,
    multiLanguagePdf: true,
    autoCreditNotes: true,
    viesReverseCharge: true,
    countsCancelledOrDrafts: false,
    trialDays: 7,
    tagline: '$29/month flat — UNLIMITED valid EN 16931 docs + DATEV EXTF (SKR03/SKR04) export for German Steuerberater.',
  },
};

export interface QuotaCheckResult {
  allowed: boolean;
  plan: PlanDefinition;
  usedBillableDocs: number;
  skippedNonBillableDocs: number;
  remainingDocs: number | null; // null = unlimited
  reason?: string;
}

/**
 * Enforces transparent plan limits.
 * Guarantees cancelled/draft/test orders are NEVER counted toward quota, and dev stores have unlimited sandbox testing.
 */
export function checkPlanQuota(
  shop: ShopSettings,
  usage: MonthlyUsageSummary,
): QuotaCheckResult {
  const plan = PLAN_DEFINITIONS[shop.plan] ?? PLAN_DEFINITIONS.free;

  if (plan.monthlyValidDocLimit === null) {
    return {
      allowed: true,
      plan,
      usedBillableDocs: usage.billableDocsCount,
      skippedNonBillableDocs: usage.nonBillableSkippedCount,
      remainingDocs: null,
    };
  }

  // Shopify Development / Partner Sandbox stores enjoy unlimited testing on Free tier
  if (shop.plan === 'free' && shop.isDevStore) {
    return {
      allowed: true,
      plan,
      usedBillableDocs: usage.billableDocsCount,
      skippedNonBillableDocs: usage.nonBillableSkippedCount,
      remainingDocs: null,
    };
  }

  const remaining = Math.max(0, plan.monthlyValidDocLimit - usage.billableDocsCount);
  if (usage.billableDocsCount >= plan.monthlyValidDocLimit) {
    return {
      allowed: false,
      plan,
      usedBillableDocs: usage.billableDocsCount,
      skippedNonBillableDocs: usage.nonBillableSkippedCount,
      remainingDocs: 0,
      reason: `Monthly quota reached (${usage.billableDocsCount}/${plan.monthlyValidDocLimit} valid docs on ${plan.name}). Upgrade to Starter ($14/mo) or Growth Flat ($29/mo unlimited).`,
    };
  }

  return {
    allowed: true,
    plan,
    usedBillableDocs: usage.billableDocsCount,
    skippedNonBillableDocs: usage.nonBillableSkippedCount,
    remainingDocs: remaining,
  };
}

export function canExportDatev(shop: ShopSettings): {
  allowed: boolean;
  reason?: string;
} {
  const plan = PLAN_DEFINITIONS[shop.plan] ?? PLAN_DEFINITIONS.free;
  if (plan.datevExportEnabled) return { allowed: true };
  return {
    allowed: false,
    reason: `DATEV EXTF export requires the Growth Flat ($29/month) plan (current plan: ${plan.name}).`,
  };
}

/**
 * Official Shopify Admin GraphQL Billing API mutation (`appSubscriptionCreate`).
 * Creates recurring 30-day Shopify App Store subscriptions with 7-day trial support.
 */
export const APP_SUBSCRIPTION_CREATE_MUTATION = `
mutation AppSubscriptionCreate(
  $name: String!
  $returnUrl: URL!
  $trialDays: Int
  $test: Boolean
  $lineItems: [AppSubscriptionLineItemInput!]!
) {
  appSubscriptionCreate(
    name: $name
    returnUrl: $returnUrl
    trialDays: $trialDays
    test: $test
    lineItems: $lineItems
  ) {
    userErrors {
      field
      message
    }
    confirmationUrl
    appSubscription {
      id
      name
      status
      test
      trialDays
    }
  }
}
`.trim();

export interface GraphQLBillingPayload {
  query: string;
  variables: {
    name: string;
    returnUrl: string;
    trialDays: number;
    test: boolean;
    lineItems: Array<{
      plan: {
        appRecurringPricingDetails: {
          price: { amount: number; currencyCode: 'USD' };
          interval: 'EVERY_30_DAYS';
        };
      };
    }>;
  };
}

export function buildShopifySubscriptionMutation(params: {
  planTier: Exclude<PlanTier, 'free'>;
  returnUrl: string;
  isTest: boolean;
}): GraphQLBillingPayload {
  const plan = PLAN_DEFINITIONS[params.planTier];
  return {
    query: APP_SUBSCRIPTION_CREATE_MUTATION,
    variables: {
      name: plan.name,
      returnUrl: params.returnUrl,
      trialDays: plan.trialDays,
      test: params.isTest,
      lineItems: [
        {
          plan: {
            appRecurringPricingDetails: {
              price: {
                amount: plan.priceUsdMonthly,
                currencyCode: 'USD',
              },
              interval: 'EVERY_30_DAYS',
            },
          },
        },
      ],
    },
  };
}

export interface CreateSubscriptionResult {
  mode: 'SHOPIFY_GRAPHQL' | 'LOCAL_SIMULATION';
  confirmationUrl: string;
  subscriptionId: string;
  status: string;
  graphqlPayload: GraphQLBillingPayload;
}

/**
 * Executes Shopify Admin GraphQL `appSubscriptionCreate` when a live Shopify access token is present,
 * or returns a local test confirmation URL for sandbox / offline development.
 */
export async function createShopifySubscription(params: {
  shop: ShopSettings;
  planTier: Exclude<PlanTier, 'free'>;
  appUrl: string;
  apiVersion: string;
  fetchFn?: typeof fetch;
}): Promise<CreateSubscriptionResult> {
  const returnUrl = `${params.appUrl}/api/billing/callback?shop=${encodeURIComponent(params.shop.shopDomain)}&plan=${params.planTier}`;
  const graphqlPayload = buildShopifySubscriptionMutation({
    planTier: params.planTier,
    returnUrl,
    isTest: params.shop.isDevStore,
  });

  if (!params.shop.accessToken) {
    // Clean sandbox mode for local testing without live Shopify Admin token
    const simId = `gid://shopify/AppSubscription/local-${Date.now()}`;
    return {
      mode: 'LOCAL_SIMULATION',
      confirmationUrl: `${returnUrl}&charge_id=${encodeURIComponent(simId)}`,
      subscriptionId: simId,
      status: 'PENDING',
      graphqlPayload,
    };
  }

  const fetchImpl = params.fetchFn ?? fetch;
  const endpoint = `https://${params.shop.shopDomain}/admin/api/${params.apiVersion}/graphql.json`;
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': params.shop.accessToken,
    },
    body: JSON.stringify(graphqlPayload),
  });

  if (!resp.ok) {
    throw new Error(`Shopify GraphQL Billing API HTTP ${resp.status}`);
  }

  const json = (await resp.json()) as {
    data?: {
      appSubscriptionCreate?: {
        userErrors?: Array<{ field?: string[]; message: string }>;
        confirmationUrl?: string;
        appSubscription?: { id: string; status: string };
      };
    };
    errors?: Array<{ message: string }>;
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(`Shopify GraphQL error: ${json.errors.map((e) => e.message).join('; ')}`);
  }

  const created = json.data?.appSubscriptionCreate;
  if (created?.userErrors && created.userErrors.length > 0) {
    throw new Error(
      `Shopify Billing userErrors: ${created.userErrors.map((e) => e.message).join('; ')}`,
    );
  }
  if (!created?.confirmationUrl || !created.appSubscription?.id) {
    throw new Error('Shopify Billing API returned incomplete subscription payload');
  }

  return {
    mode: 'SHOPIFY_GRAPHQL',
    confirmationUrl: created.confirmationUrl,
    subscriptionId: created.appSubscription.id,
    status: created.appSubscription.status,
    graphqlPayload,
  };
}
