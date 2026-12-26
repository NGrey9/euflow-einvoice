import path from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  appUrl: string;
  databasePath: string;
  shopifyApiKey: string;
  shopifyApiSecret: string;
  shopifyApiVersion: string;
  shopifyScopes: string;
  defaultShopDomain: string;
  viesTimeoutMs: number;
  viesCacheTtlHours: number;
  viesLiveEnabled: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number.parseInt(env.PORT ?? '3456', 10);
  return {
    port: Number.isFinite(port) && port > 0 ? port : 3456,
    host: env.HOST ?? '127.0.0.1',
    appUrl: (env.APP_URL ?? 'http://127.0.0.1:3456').replace(/\/+$/, ''),
    databasePath: env.DATABASE_PATH
      ? path.resolve(env.DATABASE_PATH)
      : path.resolve(process.cwd(), 'data', 'euflow.sqlite'),
    shopifyApiKey: env.SHOPIFY_API_KEY ?? 'euflow_dev_client_id',
    shopifyApiSecret: env.SHOPIFY_API_SECRET ?? 'euflow_dev_webhook_secret',
    shopifyApiVersion: env.SHOPIFY_API_VERSION ?? '2026-01',
    shopifyScopes:
      env.SHOPIFY_SCOPES ??
      'read_orders,read_customers,read_merchant_managed_fulfillment_orders',
    defaultShopDomain: env.DEFAULT_SHOP_DOMAIN ?? 'demo-berlin-gmbh.myshopify.com',
    viesTimeoutMs: Number.parseInt(env.VIES_TIMEOUT_MS ?? '5000', 10) || 5000,
    viesCacheTtlHours: Number.parseInt(env.VIES_CACHE_TTL_HOURS ?? '24', 10) || 24,
    viesLiveEnabled: (env.VIES_LIVE_ENABLED ?? 'false').toLowerCase() === 'true',
  };
}
