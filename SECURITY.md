# Security Policy

## Supported Versions

Security patches are actively maintained for the current `1.x` release line:

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities publicly in GitHub Issues, Discussions, or Pull Requests before coordinated triage is complete.

Report vulnerabilities privately through either channel:

1. **GitHub Private Vulnerability Reporting (Preferred):**
   [https://github.com/NGrey9/euflow-einvoice/security/advisories/new](https://github.com/NGrey9/euflow-einvoice/security/advisories/new)
2. **Direct Maintainer Security Email:**
   `nguyennhanqng123@gmail.com` (subject prefix: `[EUFlow E-Invoice Security]`)

Please include:
- Affected component (`src/einvoice/`, `src/compliance/`, `src/shopify/`, `src/server/`, `shopify.app.toml`, or `docs/`) and version/commit SHA.
- Minimal reproduction steps, sanitized XML/webhook payload, and observed vs. expected behavior.
- Potential impact (e.g., Shopify HMAC bypass, XML injection/entity expansion, GoBD ledger mutation or sequence gap, billing privilege escalation, XSS in Admin UI or XML Inspector, or `Content-Disposition` header injection).

## Response & Remediation SLA

We follow coordinated vulnerability disclosure practices aligned with OpenSSF recommendations and Shopify App Store security expectations:

- **Initial Acknowledgement:** Within **48 hours** of report receipt.
- **Triage & Severity Classification:** Within **5 business days**, with reproducibility confirmation and remediation target.
- **Critical / Actively Exploited Issues:** Prioritized for emergency patch and mitigation guidance within **24–72 hours**.
- **Standard Coordinated Disclosure Window:** **90 calendar days** from initial report, or earlier upon mutual agreement once a verified fix and regression test are published.
- **Credit:** Reporters are credited in `CHANGELOG.md` and GitHub Security Advisories unless anonymity is requested.

## Security Architecture & Automated Invariants

EUFlow E-Invoice enforces the following security controls, each backed by automated tests in `tests/`:

- **Cryptographic Shopify Webhook Verification (`src/shopify/hmac.ts`, `src/server/app.ts`):** Raw JSON request bodies are preserved as exact `Buffer` bytes before parsing and verified against `X-Shopify-Hmac-Sha256` using `crypto.timingSafeEqual`. Missing or invalid signatures are strictly rejected with HTTP `401`.
- **Fail-Safe EU VIES Compliance (`src/compliance/vies.ts`):** Outbound requests to European Commission VIES REST/SOAP endpoints transmit only the buyer country code and VAT number (zero order PII). When VIES is unreachable or times out, EUFlow fails safe and never automatically grants 0% Reverse Charge (`AE`) or Intra-Community (`K`) tax exemptions.
- **GoBD Immutability & Tamper Evidence (`src/compliance/ledger.ts`):** Finalized invoices and credit notes are protected by SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers plus a per-shop SHA-256 hash chain (`prev_hash` -> `record_hash`) verifiable via `GET /api/audit/verify`.
- **Server-Owned Billing & Auth Field Isolation (`src/server/app.ts`):** `PUT /api/shop` strictly rejects client-side modification of `plan`, `isDevStore`, `accessToken`, `billingSubscriptionId`, and `billingStatus`. Document prefixes are restricted to `[A-Za-z0-9_-]{1,16}`, and download `Content-Disposition` filenames are strictly sanitized against CRLF/quote/path injection.
- **Embedded Shopify Frame Security & DOM-Safe Rendering (`src/server/app.ts`, `src/server/ui/dashboard.ts`):** Serves `Content-Security-Policy: frame-ancestors https://*.myshopify.com https://admin.shopify.com 'self';` and renders dynamic ledger and plan data strictly via DOM node creation (`textContent` / `replaceChildren`) with zero raw HTML sinks.
- **Zero-Upload Client-Side XML Inspector (`docs/index.html`, `docs/app.js`):** The public GitHub Pages inspector parses and validates XRechnung / ZUGFeRD XML exclusively inside the user's browser using native `DOMParser` (zero network requests, zero external CDNs, zero raw HTML DOM sinks).
