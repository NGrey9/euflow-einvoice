# EUFlow E-Invoice

**Open-Core EN 16931 (`XRechnung 3.0.2` / `ZUGFeRD 2.3` / `Factur-X` PDF/A-3B), GoBD Immutable SQLite WAL Ledger, EU VIES Reverse Charge, DATEV EXTF v700 & Shopify App**

[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)
[![Node.js >=24](https://img.shields.io/badge/Node.js-%3E%3D24.0.0-38bdf8.svg)](https://nodejs.org/)
[![Standard: EN 16931](https://img.shields.io/badge/EN%2016931-XRechnung%203.0.2%20%7C%20ZUGFeRD%202.3-0f766e.svg)](https://ngrey9.github.io/euflow-einvoice/)

> **Live v1.1.1 XRechnung 3.0.2 & UBL 2.1 Compliance Workbench (Zero Server Upload · Strict CSP):**
> **[https://ngrey9.github.io/euflow-einvoice/](https://ngrey9.github.io/euflow-einvoice/)**
> Validate UN/CEFACT CII D16B and OASIS UBL 2.1 invoices directly inside your browser across 3 German/EU enterprise presets (Valid XRechnung 3.0.2, Broken Legacy ERP catching `BR-DE-15`/`BR-CO-10`/`BR-S-08`/`BR-DE-17`, and Cross-Border Reverse-Charge `AE`), preview deterministic **Auto-Fix XML Diffs**, and export **Executive Audit Reports (JSON & Printable HTML)** with **zero bytes uploaded to any server**.
>
> **Commercial Pro Pack (Live USD Checkout via Polar.sh Merchant of Record):**
> **[Solo Pro (`$49` one-time)](https://buy.polar.sh/polar_cl_Ecg7jBMaMuCuO8c88FbUi8gv3fRfF7Ih168TK2LUhVG)** · **[Team & ERP (`$149` one-time)](https://buy.polar.sh/polar_cl_hSkScguYzT1T7E9G771Du2MqtoK9DiWVBnffI1geyzY)** — Instant **License Key** + **`euflow-einvoice-pro-v1.0.0.zip`** (`223,359 B`, SHA-256 `ccb4fcfa9fb575528d61eb6ad9eeb46797858916c55a31e61e52f91c7d5bc1c2`) & **`.sha256`** delivery (kept strictly separate from this public MIT repository).

---

## Germany's January 1, 2027 B2B E-Rechnung Mandate

Under Germany's *Wachstumschancengesetz* (§ 14 UStG), structured EN 16931 electronic invoicing is rolling out in binding statutory phases:

| Effective Date | Statutory Requirement (Germany B2B) |
| :--- | :--- |
| **January 1, 2025** | All domestic B2B businesses must be able to **receive** structured EN 16931 e-invoices (`XRechnung` or `ZUGFeRD 2.3`). |
| **January 1, 2027** | Mandatory B2B **issuance** of EN 16931 e-invoices for German businesses with prior-year revenue **above €800,000**. Paper/plain PDF invoices without structured XML cease to be valid B2B defaults. |
| **January 1, 2028** | Mandatory B2B **issuance** for all remaining domestic B2B businesses regardless of turnover. |

**EUFlow E-Invoice** is an open-source, MIT-licensed TypeScript/Node.js 24 compliance engine and Shopify Embedded App engineered specifically for DACH and EU B2B merchants, ERP teams, and German tax advisors (*Steuerberater*).

---

## Core Engineering Capabilities

### 1. EN 16931 UN/CEFACT CII D16B Engine (`src/einvoice/`)
- **Strict XSD-Ordered XML Generator (`src/einvoice/cii-generator.ts`):** Emits `rsm:CrossIndustryInvoice` in exact UN/CEFACT CII D16B element order (`IncludedSupplyChainTradeLineItem` -> `ApplicableHeaderTradeAgreement` -> `ApplicableHeaderTradeDelivery` -> `ApplicableHeaderTradeSettlement`) for both:
  - **XRechnung 3.0.2** (`urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`) with `BuyerReference` / `Leitweg-ID` (`BT-10`), Seller Contact (`BG-6`), and Electronic Addresses (`BT-34` / `BT-49`).
  - **ZUGFeRD 2.3 / Factur-X EN 16931** (`urn:cen.eu:en16931:2017`).
- **Exact Integer-Cent Arithmetic (`src/einvoice/money.ts`):** Eliminates IEEE-754 floating-point drift across line totals (`BT-131`), document allowances/charges (`BG-20`/`BG-21`), VAT buckets (`BG-23`), and header totals (`BT-106`..`BT-115`).
- **Independent Document & Raw XML Validator (`src/einvoice/validator.ts`):** Validates `BR-01`..`BR-65`, `BR-CO-10`..`BR-CO-26` (0-cent tolerance), `BR-DE-1`..`BR-DE-21`, **KoSIT Leitweg-ID ISO 7064 Mod 97-10**, **ISO 13616 IBAN Mod-97**, **ISO 4217**, **ISO 3166-1 alpha-2**, and **Credit Notes (`TypeCode 381`)** referencing preceding invoices (`BG-3` / `BT-25` & `BT-26`).
- **PDF/A-3B Hybrid Generator & Extractor (`src/einvoice/pdfa3.ts`):** Renders multilingual visual invoices (**DE / FR / EN**), embeds sRGB `OutputIntent /GTS_PDFA1` and PDF/A-3B Factur-X XMP metadata (`pdfaid:part=3`, `pdfaid:conformance=B`), attaches **`factur-x.xml`** with `/AFRelationship /Alternative`, and ships `extractFacturXXml(pdfBytes)` verified byte-for-byte.

### 2. GoBD Ledger, EU VIES & DATEV EXTF (`src/compliance/`)
- **Immutable GoBD SQLite WAL Ledger (`src/compliance/ledger.ts`):** Built on Node.js 24 native `node:sqlite` (zero native C++ build toolchains) with `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL`, `BEGIN IMMEDIATE` serialization, gapless sequential numbering per `(shop, doc_type, fiscal_year)` stress-tested across concurrent OS Worker Threads, SQLite `BEFORE UPDATE` / `BEFORE DELETE` immutability triggers, and a **SHA-256 hash chain** (`prev_hash` -> `record_hash`).
- **EU-27 + XI VIES Validator & Reverse Charge Classifier (`src/compliance/vies.ts`):** Validates VAT syntax for all 27 EU member states (normalizing `GR` -> `EL`) plus Northern Ireland (`XI`), queries the European Commission VIES REST API with automatic SOAP fallback and SQLite caching, and enforces a **fail-safe compliance fallback** (never auto-exempting VAT when VIES is unreachable). Classifies Domestic (`S`), Reverse Charge Services (`AE`), Intra-Community Supply (`K`), Non-EU Export (`G`), and Kleinunternehmer § 19 UStG (`E`).
- **DATEV EXTF v700 Exporter (`src/compliance/datev.ts`):** Outputs German *Steuerberater*-ready `"EXTF";700;21;"Buchungsstapel";12` CSV files with German decimal commas (`119,00`), `;` delimiters, `CRLF` endings, **SKR03** (`8400`/`8300`/`8336`/`8125`/`8120`/`8100`) and **SKR04** (`4400`/`4300`/`4336`/`4125`/`4120`/`4100`) accounts, `BU-Schlüssel` (`3`, `2`, `94`, `41`, `40`), `S`/`H` indicators for Invoices (`380`) vs. Credit Notes (`381`), and `EU-Land u. UStID`.

### 3. Shopify App Server, HMAC Webhooks & Zero-Gouging Billing (`src/shopify/`, `src/server/`)
- **Cryptographic Webhook Verification (`src/shopify/hmac.ts`):** Captures raw `Buffer` bytes and validates `X-Shopify-Hmac-Sha256` with `crypto.timingSafeEqual`, rejecting missing or tampered signatures with HTTP `401`.
- **Full Order, Refund & Mandatory GDPR Webhooks (`src/shopify/webhooks.ts`):** Handles `orders/create`, `orders/paid`, `refunds/create` (auto-issuing **Credit Note `381`**), `app/uninstalled`, plus all three mandatory Shopify GDPR compliance topics (`customers/data_request`, `customers/redact`, `shop/redact`).
- **Zero-Gouging Quota Accounting (`src/shopify/billing.ts`):** Cancelled, draft, voided, and test orders are tracked separately with `counts_toward_quota = 0` — they never consume GoBD invoice numbers or monthly plan limits. Integrates Shopify Admin GraphQL `appSubscriptionCreate` (`Free` 25 docs/Dev unlimited, `Starter` $14/mo 300 docs, `Growth Flat` $29/mo unlimited + DATEV EXTF).
- **Hardened Embedded Polaris Admin UI (`src/server/ui/dashboard.ts`):** Zero external CDNs, zero raw HTML DOM sinks, `frame-ancestors https://*.myshopify.com https://admin.shopify.com 'self'` CSP header, and server-side protection against billing field tampering via `PUT /api/shop`.

---

## Quickstart: Run, Generate & Validate Locally

### Prerequisites
- **Node.js `>= 24.0.0`** (uses built-in `node:sqlite`)
- **npm**

### 1. Install, Typecheck, Build & Run Full Test Suite

```bash
git clone https://github.com/NGrey9/euflow-einvoice.git
cd euflow-einvoice

npm ci
npm run typecheck
npm run build
npm test
```

### 2. Start the Local Server & Admin Dashboard

```bash
cp .env.example .env
npm start
```

Open **`http://127.0.0.1:3456`** to:
1. Issue a validated **XRechnung 3.0.2** + **ZUGFeRD 2.3 PDF/A-3** invoice (DE 19%, B2G Leitweg-ID, DE->FR Reverse Charge `AE`, or DE->NL Intra-Community `K`).
2. Download **XRechnung XML**, **ZUGFeRD PDF/A-3** (`DE` / `FR` / `EN`), or **DATEV EXTF CSV** (`SKR03` / `SKR04`).
3. Trigger **Refund (`TypeCode 381`)** and verify the **GoBD SHA-256 Audit Chain** with 1 click.

### 3. Validate Any XRechnung / CII XML via HTTP API

```bash
# Health check
curl http://127.0.0.1:3456/health

# Validate an XRechnung 3.0.2 / ZUGFeRD 2.3 XML file against EN 16931 rules
curl -X POST http://127.0.0.1:3456/api/validator/xml \
  -H "Content-Type: application/json" \
  -d '{"xml":"<rsm:CrossIndustryInvoice ...>...</rsm:CrossIndustryInvoice>"}'

# Validate an EU-27 VAT ID format (+ optional VIES check)
curl -X POST http://127.0.0.1:3456/api/vies/validate \
  -H "Content-Type: application/json" \
  -d '{"vatId":"FR40303265045"}'
```

### Core HTTP Endpoints
- `GET /` — Embedded Shopify Polaris Admin UI
- `GET /health` — Service & supported standards status
- `POST /webhooks/shopify` & `POST /webhooks/compliance` — HMAC SHA-256 verified Shopify business & GDPR webhooks
- `GET /api/invoices/:id/xrechnung.xml` — XRechnung 3.0.2 CII XML download
- `GET /api/invoices/:id/facturx.xml` — ZUGFeRD 2.3 / Factur-X CII XML download
- `GET /api/invoices/:id/zugferd.pdf?lang=de|fr|en` — PDF/A-3B hybrid with embedded `factur-x.xml`
- `GET /api/export/datev?shop=...&chart=SKR03|SKR04&from=YYYY-MM-DD&to=YYYY-MM-DD` — DATEV EXTF v700 CSV export
- `GET /api/audit/verify?shop=...` — GoBD SHA-256 chain & gapless sequence verification
- `POST /api/vies/validate` — EU-27 + XI VAT validation
- `POST /api/validator/xml` — Independent EN 16931 CII XML validation
- `POST /api/billing/subscribe` — Shopify Admin GraphQL `appSubscriptionCreate` flow

---

## Automated Verification Suite

Running `npm test` executes the full TypeScript compiler build plus all 7 automated verification suites:

| Suite | Coverage |
| :--- | :--- |
| `tests/einvoice-xml-validator.test.ts` | KoSIT Leitweg-ID Mod 97-10, ISO 13616 IBAN Mod-97, mixed 19%+7% XRechnung 3.0.2, CII D16B XSD order, Reverse Charge `AE` & Intra-Community `K`, Credit Note `381`, 1-cent tamper detection, tax-inclusive Shopify order reconciliation |
| `tests/pdfa3-hybrid.test.ts` | Multilingual DE/FR/EN PDF/A-3B generation, Credit Note `381` PDF, `/AFRelationship /Alternative`, XMP `pdfaid=3B`, byte-for-byte `extractFacturXXml` round-trip |
| `tests/gobd-ledger-concurrency.test.ts` | 50 concurrent WAL writes + 5 parallel OS Worker Threads (0 sequence gaps / 0 duplicates), rollback atomicity, zero-quota cancelled/draft orders, SQLite immutability triggers, SHA-256 tamper detection |
| `tests/vies-reverse-charge.test.ts` | EU-27 (+ `GR`->`EL`, `XI`) syntax checks, VIES REST + SOAP fallback + SQLite cache + safe compliance fallback, full tax decision matrix (`S`/`AE`/`K`/`G`/`E`) |
| `tests/datev-extf.test.ts` | DATEV EXTF v700 header, SKR03/SKR04 mappings, `BU-Schlüssel` (`3`/`2`/`94`/`41`/`40`), German decimal comma, `S`/`H` Credit Note reversals |
| `tests/shopify-server-e2e.test.ts` | Real HMAC SHA-256 `401` rejections, `orders/paid` -> `refunds/create` (`381`), HTTP PDF/A-3 & DATEV downloads, exact 25-doc Free quota boundary with 10 skipped orders, Shopify GraphQL Billing API, all 3 GDPR compliance webhooks, live TCP smoke test, XSS & privilege-escalation hardening |
| `tests/verify-repo.test.mjs` | Zero-dependency OpenSSF hygiene, GitHub Pages HTML/link/security audit, and unit tests for the client-side browser XRechnung XML Inspector (`docs/app.js`) |

---

## Repository Structure

```text
euflow-einvoice/
├── .github/workflows/ci.yml        # Node.js 24 Linux + Windows CI matrix
├── .env.example                    # Clean runtime template (zero secrets)
├── shopify.app.toml                # Shopify App CLI v3 config & mandatory GDPR webhooks
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── LICENSE                         # MIT License (2026 Nguyen Thanh Nhan / VeriStack Studio)
├── SECURITY.md                     # Coordinated vulnerability disclosure & security invariants
├── CONTRIBUTING.md                 # Engineering invariants & local verification workflow
├── CHANGELOG.md                    # Keep a Changelog history
├── src/
│   ├── index.ts                    # Fastify server entrypoint
│   ├── config.ts                   # Environment configuration loader
│   ├── types/invoice.ts            # EN 16931 (BT-1..BT-157) & Shopify webhook types
│   ├── einvoice/                   # money.ts, cii-generator.ts, validator.ts, pdfa3.ts, shopify-mapper.ts
│   ├── compliance/                 # ledger.ts (GoBD WAL), vies.ts (EU-27), datev.ts (EXTF v700)
│   ├── shopify/                    # hmac.ts, billing.ts, webhooks.ts
│   └── server/                     # app.ts, ui/dashboard.ts
├── tests/                          # 6 Vitest suites + verify-repo.test.mjs
└── docs/                           # GitHub Pages portal + Interactive Browser XML Inspector
    ├── index.html                  # Landing page + zero-upload XRechnung 3.0.2 Inspector
    ├── privacy.html                # GDPR + Shopify Protected Customer Data Policy
    ├── terms.html                  # Terms of Service & EULA
    ├── support.html                # Shopify App Store Support & SLA
    ├── app.js                      # Client-side EN 16931 / XRechnung CII XML Inspector
    ├── styles.css                  # Zero-CDN responsive stylesheet
    ├── favicon.svg
    └── .nojekyll
```

---

## Commercial Pro Pack (Live Polar.sh USD Checkout)

The complete EUFlow E-Invoice engine, GoBD WAL ledger, DATEV EXTF exporter, Shopify app, and offline browser workbench in this repository are free and open-source under the **MIT License**. For engineering teams and ERP integrators deploying ahead of **January 1, 2027**, the **Commercial Pro Pack** is available with instant USD checkout via **Polar.sh** (Merchant of Record):

- **EUFlow Solo Pro (`$49 USD` one-time via Polar.sh MoR):** [Buy Solo Pro — $49 USD on Polar.sh](https://buy.polar.sh/polar_cl_Ecg7jBMaMuCuO8c88FbUi8gv3fRfF7Ih168TK2LUhVG) — Instant **License Key** + deterministic **`euflow-einvoice-pro-v1.0.0.zip`** (`223,359 B`) & **`.sha256`** download (Germany `01/01/2027` § 14 UStG XRechnung playbook, zero-dependency `BigInt` cent-exact `erp-csv-to-xrechnung-mapper.mjs` CLI + multi-line ERP CSV fixture, and GoBD 8–10 year archiving & DATEV handover checklist).
- **EUFlow Team & ERP (`$149 USD` one-time, unlimited org seats, via Polar.sh MoR):** [Buy Team & ERP — $149 USD on Polar.sh](https://buy.polar.sh/polar_cl_hSkScguYzT1T7E9G771Du2MqtoK9DiWVBnffI1geyzY) — Instant organization **License Key** + **`euflow-einvoice-pro-v1.0.0.zip`** (`223,359 B`) & **`.sha256`**, pinned-SHA GitHub Actions XRechnung CI compliance gate (`xrechnung-ci-gate.yml`), multi-entity ERP CSV-to-CII mapper workflows, full playbook/checklists, and global VAT/GST invoice.
- **Commercial Archive Integrity & Zero-Leak Separation (`euflow-einvoice-pro-v1.0.0.zip`):** Paid Pro Pack templates and playbooks are delivered exclusively via Polar.sh File Download Benefit (never bundled inside this public MIT repository). Verify your downloaded archive offline against SHA-256 `ccb4fcfa9fb575528d61eb6ad9eeb46797858916c55a31e61e52f91c7d5bc1c2` (`223,359 B`). Covered by VeriStack Studio's [14-Day Refund Policy](https://ngrey9.github.io/veristack-studio/refund.html).

---

## DACH B2B Compliance Advisory & Managed Shopify Rollout

Running a German or EU B2B Shopify Plus store, custom ERP bridge, or multi-entity *Steuerberater* DATEV workflow ahead of the **January 1, 2027** deadline?

- **EU E-Invoicing Readiness Sprint (`$1,200–$1,800`, fixed scope):** EN 16931 / XRechnung 3.0.2 / UBL 2.1 pipeline audit, Leitweg-ID / VIES Reverse Charge validation rules, and DATEV EXTF SKR03/SKR04 mapping verified against your *Steuerberater* test file.
- **Managed Shopify / ERP Rollout (`$4,500–$12,000`):** Production deployment with hardened HTTPS webhook ingestion, GoBD archive backup topology, multi-store tax-regime rules, automated Credit Note `381` reconciliation, and handover runbooks.

Get in touch directly with the maintainer:
- **EU E-Invoicing Readiness Sprint (VeriStack Studio):** [https://ngrey9.github.io/veristack-studio/#services](https://ngrey9.github.io/veristack-studio/#services)
- **VeriStack Studio Contact:** [https://ngrey9.github.io/veristack-studio/#contact](https://ngrey9.github.io/veristack-studio/#contact)
- **Direct Email:** [nguyennhanqng123@gmail.com](mailto:nguyennhanqng123@gmail.com)

---

## Legal, Privacy & Support Portal

Published via GitHub Pages for Shopify App Store compliance and developer transparency:
- **Live Browser XML Inspector & Overview:** [https://ngrey9.github.io/euflow-einvoice/](https://ngrey9.github.io/euflow-einvoice/)
- **Privacy Policy (GDPR + Shopify Protected Customer Data):** [https://ngrey9.github.io/euflow-einvoice/privacy.html](https://ngrey9.github.io/euflow-einvoice/privacy.html)
- **Terms of Service & EULA:** [https://ngrey9.github.io/euflow-einvoice/terms.html](https://ngrey9.github.io/euflow-einvoice/terms.html)
- **Support & SLA:** [https://ngrey9.github.io/euflow-einvoice/support.html](https://ngrey9.github.io/euflow-einvoice/support.html)

---

## Transparency: AI-Assisted Development

EUFlow E-Invoice is architected, reviewed, and maintained under direct human engineering oversight by **Nguyen Thanh Nhan (`NGrey9` / VeriStack Studio)** using AI-assisted software engineering tools. Every compliance invariant — UN/CEFACT CII D16B XSD element ordering, exact cent rounding, KoSIT Leitweg-ID and ISO 13616 IBAN checksums, PDF/A-3B `factur-x.xml` extraction, GoBD SQLite WAL concurrency and triggers, DATEV EXTF formatting, and Shopify HMAC/GDPR webhook enforcement — is deterministically validated by automated tests on every push in CI.

> **Tax & Legal Disclaimer:** EUFlow E-Invoice is technical e-invoicing and accounting-export software. Always verify generated XRechnung/ZUGFeRD files and DATEV EXTF batches with your German *Steuerberater* or qualified EU VAT advisor before filing statutory tax returns.

## Maintainer & License

- **Maintainer:** Nguyen Thanh Nhan (`NGrey9`) — **VeriStack Studio**
- **Email:** `nguyennhanqng123@gmail.com`
- **Repository:** [https://github.com/NGrey9/euflow-einvoice](https://github.com/NGrey9/euflow-einvoice)
- **License:** [MIT License](./LICENSE)
