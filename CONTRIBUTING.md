# Contributing to EUFlow E-Invoice

Thank you for helping improve **EUFlow E-Invoice**, an open-source MIT compliance engine and Shopify App for European **EN 16931** (`XRechnung 3.0.2` / `ZUGFeRD 2.3` / `Factur-X` PDF/A-3B), **GoBD**, **EU VIES**, and **DATEV EXTF v700** e-invoicing.

## Prerequisites

- **Node.js `>= 24.0.0`** (required for built-in `node:sqlite`)
- **npm**
- **Git**

## Core Engineering Invariants

1. **Exact Integer-Cent Math (`src/einvoice/money.ts`):** Never introduce floating-point decimal accumulation for line totals, allowances/charges, VAT breakdowns, or header monetary summations. All EN 16931 totals (`BT-106`..`BT-115`) must reconcile to `0` cents error.
2. **Strict UN/CEFACT CII D16B XSD Ordering (`src/einvoice/cii-generator.ts`, `src/einvoice/validator.ts`):** Preserve exact XSD child element sequence (`IncludedSupplyChainTradeLineItem` -> `ApplicableHeaderTradeAgreement` -> `ApplicableHeaderTradeDelivery` -> `ApplicableHeaderTradeSettlement`) and verify round-trip validation on every XML change.
3. **GoBD Immutability & Gapless Sequencing (`src/compliance/ledger.ts`):** Never bypass `BEGIN IMMEDIATE` serialization, SQLite immutability triggers, or SHA-256 hash chaining. Cancelled, draft, voided, and test orders must remain isolated from sequential document numbering and billing quotas.
4. **Security-First Regression Tests:** Any change affecting Shopify HMAC verification, GDPR compliance webhooks, VIES safe fallback, DATEV EXTF formatting, Admin UI DOM rendering, or the browser XML Inspector (`docs/app.js`) must include automated test coverage.
5. **Clean Public Hygiene:** Never commit secrets, Shopify API keys/tokens, `.env` files, SQLite databases (`*.sqlite*`, `*.db*`), build outputs (`dist/`), `node_modules/`, local filesystem paths, unowned placeholder domains, or external CDN dependencies in `docs/`.
6. **AI-Assisted Contributions:** AI-assisted pull requests are welcome provided the contributor reviews every line, verifies compliance rules against official EN 16931 / KoSIT / DATEV specifications, passes the full test suite locally, and discloses material AI assistance in the PR description.

## Local Verification Workflow

Before opening a pull request, run the full verification suite locally:

```bash
# 1. Install dependencies from lockfile
npm ci

# 2. Strict TypeScript type-checking
npm run typecheck

# 3. Compile TypeScript to dist/
npm run build

# 4. Run all 6 Vitest suites + repository/GitHub Pages/XML Inspector governance tests
npm test
```

You can also run the zero-dependency repository & browser XML Inspector verifier standalone:

```bash
node --test tests/verify-repo.test.mjs
```

## Pull Request Process

1. Fork `https://github.com/NGrey9/euflow-einvoice` and create a focused branch from `main`.
2. Keep commits clean, atomic, and free of untracked artifacts (`dist/`, `data/`, `*.sqlite*`, `.env`).
3. Confirm GitHub Actions CI passes on both `ubuntu-latest` and `windows-latest`.
4. Update `README.md`, `docs/`, or `CHANGELOG.md` whenever changing EN 16931 validation rules, DATEV mappings, Shopify scopes/webhooks, or public APIs.

## Licensing

By contributing to EUFlow E-Invoice, you agree that your contributions will be licensed under the [MIT License](./LICENSE).

## Security Issues

If you discover a security vulnerability, please follow [SECURITY.md](./SECURITY.md) rather than opening a public issue.
