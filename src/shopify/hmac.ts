import crypto from 'node:crypto';

/**
 * Computes the official Shopify Webhook HMAC-SHA256 Base64 signature over the exact raw request body.
 */
export function computeShopifyWebhookHmac(
  rawBody: Buffer | string,
  apiSecret: string,
): string {
  const buf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  return crypto.createHmac('sha256', apiSecret).update(buf).digest('base64');
}

/**
 * Verifies the `X-Shopify-Hmac-Sha256` webhook header using constant-time comparison (`crypto.timingSafeEqual`).
 */
export function verifyShopifyWebhookHmac(
  rawBody: Buffer | string,
  hmacHeader: string | undefined,
  apiSecret: string,
): boolean {
  if (!hmacHeader || !apiSecret) return false;
  const expected = computeShopifyWebhookHmac(rawBody, apiSecret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(hmacHeader.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Verifies Shopify OAuth query-string HMAC-SHA256 hex signature (for embedded app installation callback).
 */
export function verifyShopifyOAuthHmac(
  query: Record<string, string | undefined>,
  apiSecret: string,
): boolean {
  const receivedHmac = query.hmac;
  if (!receivedHmac || !apiSecret) return false;
  const message = Object.keys(query)
    .filter((k) => k !== 'hmac' && k !== 'signature' && query[k] !== undefined)
    .sort()
    .map((k) => `${k}=${query[k]}`)
    .join('&');
  const expected = crypto
    .createHmac('sha256', apiSecret)
    .update(message, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(receivedHmac.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}
