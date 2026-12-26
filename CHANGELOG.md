# Changelog

All notable changes to **EUFlow E-Invoice** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2026-12-26

### Added
- Wired live **Polar.sh** Merchant of Record USD checkout links into `docs/index.html` and `README.md` for **EUFlow Solo Pro (`$49` one-time)** and **EUFlow Team & ERP (`$149` one-time)** with instant **License Key** + **`euflow-einvoice-pro-v1.0.0.zip`** (`223,359 B`, SHA-256 `ccb4fcfa9fb575528d61eb6ad9eeb46797858916c55a31e61e52f91c7d5bc1c2`) & **`.sha256`** delivery (kept strictly separate from the public MIT repository).
- Updated `tests/verify-repo.test.mjs` and added `tests/playwright-subpath-audit.py` (`/euflow-einvoice/` Desktop `1440x900` & Mobile `390x844` + active XSS probe) enforcing exact `2/2` live Polar.sh checkout links, Strict CSP `connect-src 'none'`, and `0` `pro-pack/` leakage.

## [1.1.0] - 2026-12-26

### Added
- **XRechnung 3.0.2 & UBL 2.1 Live Compliance Workbench (`docs/`):**
  - Dual-syntax client-side parser & validator supporting both **UN/CEFACT CII D16B** (`rsm:CrossIndustryInvoice`) and **OASIS UBL 2.1** (`ubl:Invoice` / `CreditNote`) 100% offline with Strict CSP (`default-src 'none'; connect-src 'none'`).
  - **3 German & EU Enterprise Presets:** (1) Valid XRechnung 3.0.2 (`PASS 100%`, `0` errors), (2) Broken Legacy ERP Invoice (`BR-DE-15`, `BR-CO-10`, `BR-S-08`, `BR-CO-17`, `BR-DE-17`), and (3) Defective Cross-Border Intra-EU Reverse-Charge (`AE 0%` missing Buyer VAT ID `BR-AE-02` & statutory notice `BR-AE-10`), alongside Valid Credit Note `381` and Valid UBL 2.1 presets.
  - **Germany 2027 Legal Impact Trace & Filterable Diagnostics:** Every EN 16931 / KoSIT check includes `ruleId`, `BT-xx`/`BG-xx` reference, severity badge, and § 14 UStG / KoSIT business impact explanation.
  - **Deterministic Auto-Fix Diff Preview & 1-Click Patch Apply:** Generates exact XML tag diffs (`-`/`+`) for broken invoices and re-validates patched XML cleanly to `100/100 PASS`.
  - **Executive Audit Report Exports:** Downloadable JSON and XSS-safe, CSP-protected Printable HTML reports.
  - Expanded `tests/verify-repo.test.mjs` with v1.1.0 preset, UBL 2.1, Auto-Fix, Strict CSP, and XSS-escaping regression assertions.

## [1.0.0] - 2026-12-26

### Added
- **EN 16931 UN/CEFACT CII D16B Engine (`src/einvoice/`):**
  - Strict XSD-ordered XML generator (`cii-generator.ts`) supporting **XRechnung 3.0.2** (`urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`) and **ZUGFeRD 2.3 / Factur-X EN 16931** (`urn:cen.eu:en16931:2017`), including Commercial Invoices (`TypeCode 380`) and Credit Notes (`TypeCode 381`) referencing preceding invoices (`BG-3` / `BT-25` & `BT-26`).
  - Exact integer-cent monetary engine (`money.ts`) eliminating floating-point drift across line items, allowances/charges, VAT breakdowns, and header monetary totals.
  - Strict document & raw XML validator (`validator.ts`) checking `BR-01`..`BR-65`, `BR-CO-10`..`BR-CO-26`, `BR-DE-1`..`BR-DE-21`, KoSIT Leitweg-ID ISO 7064 Mod 97-10 checksums, ISO 13616 IBAN Mod-97 checksums, ISO 4217 currencies, and ISO 3166-1 alpha-2 country codes.
  - Multilingual (**DE / FR / EN**) PDF/A-3B hybrid generator and byte-exact `factur-x.xml` extractor (`pdfa3.ts`) with sRGB `OutputIntent /GTS_PDFA1`, Factur-X 1.0 PDF/A-3B XMP metadata, and `/AFRelationship /Alternative`.
  - Shopify order & refund mapper (`shopify-mapper.ts`) reconciling European tax-inclusive orders and generating Credit Note `381` documents automatically on refunds.
- **GoBD Ledger, EU VIES & DATEV EXTF Compliance (`src/compliance/`):**
  - Immutable SQLite WAL ledger (`ledger.ts`) built on Node.js 24 native `node:sqlite` with `BEGIN IMMEDIATE` serialization, gapless sequential numbering under concurrent Worker Threads, `BEFORE UPDATE`/`BEFORE DELETE` immutability triggers, SHA-256 hash chain verification, and zero-quota isolation for cancelled/draft/test orders.
  - EU-27 + Northern Ireland (`XI`) VAT syntax validator (`vies.ts`) with `GR`->`EL` normalization, European Commission VIES REST API + SOAP fallback, SQLite TTL cache, fail-safe compliance fallback, and B2B tax regime classifier (`S`, `AE`, `K`, `G`, `E`).
  - German *Steuerberater*-ready **DATEV EXTF v700** CSV exporter (`datev.ts`) supporting `SKR03` and `SKR04`, `BU-Schlüssel` (`3`, `2`, `94`, `41`, `40`), German decimal commas, `S`/`H` credit note reversals, and `EU-Land u. UStID`.
- **Shopify App Server & Hardened Embedded Admin UI (`src/shopify/`, `src/server/`, `shopify.app.toml`):**
  - Raw-body `X-Shopify-Hmac-Sha256` verification via `crypto.timingSafeEqual` (`hmac.ts`).
  - Business (`orders/create`, `orders/paid`, `refunds/create`, `app/uninstalled`) and mandatory Shopify GDPR compliance (`customers/data_request`, `customers/redact`, `shop/redact`) webhook handlers (`webhooks.ts`).
  - Shopify Admin GraphQL `appSubscriptionCreate` integration (`billing.ts`) with Free (25 docs / Dev unlimited), Starter ($14/mo), and Growth Flat ($29/mo + DATEV) tiers.
  - Self-contained Shopify Polaris-styled Admin Dashboard (`src/server/ui/dashboard.ts`) rendered strictly via safe DOM APIs (zero raw HTML sinks, zero inline event handlers, zero external CDNs).
- **OpenSSF Governance, CI & GitHub Pages Interactive Inspector (`docs/`, `tests/`, `.github/workflows/ci.yml`):**
  - MIT `LICENSE`, `README.md`, `SECURITY.md`, `CONTRIBUTING.md`, clean `.env.example`, and Linux + Windows Node.js 24 CI workflow.
  - GitHub Pages portal (`docs/`) featuring a **zero-upload client-side XRechnung 3.0.2 / EN 16931 CII XML Inspector** (`docs/index.html`, `docs/app.js`) with 1-click Invoice `380` & Credit Note `381` samples plus Shopify App Store required legal pages (`docs/privacy.html`, `docs/terms.html`, `docs/support.html`).
  - Zero-dependency repository, docs, and XML Inspector governance suite (`tests/verify-repo.test.mjs`) integrated into `npm test`.
