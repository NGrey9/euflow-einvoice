import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');

const HTML_FILES = ['index.html', 'privacy.html', 'terms.html', 'refund.html', 'support.html'];
const ALL_DOCS_FILES = [...HTML_FILES, 'styles.css', 'app.js', 'favicon.svg'];

const POLAR_EUFLOW_SOLO =
  'https://buy.polar.sh/polar_cl_Ecg7jBMaMuCuO8c88FbUi8gv3fRfF7Ih168TK2LUhVG';
const POLAR_EUFLOW_TEAM =
  'https://buy.polar.sh/polar_cl_hSkScguYzT1T7E9G771Du2MqtoK9DiWVBnffI1geyzY';
const ALLOWED_POLAR_URLS = new Set([POLAR_EUFLOW_SOLO, POLAR_EUFLOW_TEAM]);
const EXPECTED_PRO_ZIP_SHA256 =
  'ccb4fcfa9fb575528d61eb6ad9eeb46797858916c55a31e61e52f91c7d5bc1c2';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

function loadBrowserInspector() {
  const sandbox = {
    module: { exports: {} },
    exports: {},
    BigInt
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8'), sandbox, {
    filename: 'docs/app.js'
  });
  return sandbox.module.exports;
}

function inspectHtmlDocument(html, fileLabel) {
  assert.match(html, /^<!DOCTYPE html>/i, `${fileLabel}: missing <!DOCTYPE html>`);
  assert.match(html, /<html\b[^>]*\blang="en"/i, `${fileLabel}: missing <html lang="en">`);
  assert.match(html, /<meta\b[^>]*charset="UTF-8"/i, `${fileLabel}: missing UTF-8 charset meta`);
  assert.match(html, /<meta\b[^>]*name="viewport"/i, `${fileLabel}: missing viewport meta`);
  assert.match(html, /<title>[^<]+<\/title>/i, `${fileLabel}: missing <title>`);

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<script></script>')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');

  const stack = [];
  const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^<>]*?)?\/?>/g;
  let match;
  while ((match = tagRegex.exec(cleaned)) !== null) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    if (VOID_TAGS.has(tag) || full.endsWith('/>')) continue;
    if (full.startsWith('</')) {
      assert.ok(stack.length > 0, `${fileLabel}: unexpected closing tag </${tag}>`);
      const popped = stack.pop();
      assert.equal(popped, tag, `${fileLabel}: mismatched closing tag </${tag}>, expected </${popped}>`);
    } else {
      stack.push(tag);
    }
  }
  assert.deepEqual(stack, [], `${fileLabel}: unclosed HTML tags: ${stack.join(', ')}`);

  const h1Matches = cleaned.match(/<h1\b/gi) || [];
  assert.equal(h1Matches.length, 1, `${fileLabel}: expected exactly 1 <h1>, found ${h1Matches.length}`);

  const ids = new Set();
  const idRegex = /\bid="([^"]+)"/g;
  while ((match = idRegex.exec(cleaned)) !== null) {
    assert.ok(!ids.has(match[1]), `${fileLabel}: duplicate id="${match[1]}"`);
    ids.add(match[1]);
  }

  const refs = [];
  const refRegex = /\b(href|src)="([^"]+)"/g;
  while ((match = refRegex.exec(cleaned)) !== null) {
    refs.push({ attr: match[1], value: match[2] });
  }

  return { ids, refs };
}

function listFilesRecursive(dir, isRoot = true) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (
        entry.name === '.git' ||
        entry.name === 'node_modules' ||
        (isRoot && (entry.name === 'dist' || entry.name === 'data'))
      ) {
        continue;
      }
      results.push(...listFilesRecursive(path.join(dir, entry.name), false));
    } else {
      results.push(path.join(dir, entry.name));
    }
  }
  return results;
}

test('Required OpenSSF, Shopify App, CI & GitHub Pages files exist cleanly', () => {
  const requiredFiles = [
    'LICENSE',
    'README.md',
    'SECURITY.md',
    'CONTRIBUTING.md',
    'CHANGELOG.md',
    '.env.example',
    '.gitignore',
    'shopify.app.toml',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vitest.config.ts',
    '.github/workflows/ci.yml',
    'src/index.ts',
    'src/einvoice/cii-generator.ts',
    'src/einvoice/validator.ts',
    'src/einvoice/pdfa3.ts',
    'src/compliance/ledger.ts',
    'src/compliance/datev.ts',
    'src/compliance/vies.ts',
    'src/shopify/hmac.ts',
    'src/shopify/webhooks.ts',
    'src/shopify/billing.ts',
    'src/server/app.ts',
    'src/server/ui/dashboard.ts',
    'docs/.nojekyll',
    'docs/favicon.svg',
    'docs/styles.css',
    'docs/app.js',
    'docs/index.html',
    'docs/privacy.html',
    'docs/terms.html',
    'docs/refund.html',
    'docs/support.html'
  ];

  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required file: ${rel}`);
  }

  assert.equal(fs.statSync(path.join(DOCS_DIR, '.nojekyll')).size, 0, 'docs/.nojekyll must be 0 bytes');
  execFileSync(process.execPath, ['--check', path.join(DOCS_DIR, 'app.js')], { stdio: 'pipe' });
});

test('All 4 docs/ HTML pages have balanced tags, zero broken links, and GitHub Pages subpath-safe ./ URLs', () => {
  const parsedByFile = new Map();

  for (const file of HTML_FILES) {
    const html = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
    const parsed = inspectHtmlDocument(html, `docs/${file}`);
    assert.ok(parsed.ids.has('nav-toggle'), `docs/${file}: missing #nav-toggle`);
    assert.ok(parsed.ids.has('primary-nav'), `docs/${file}: missing #primary-nav`);
    parsedByFile.set(file, parsed);
  }

  // Verify inspector DOM hooks exist on index.html
  const indexIds = parsedByFile.get('index.html').ids;
  for (const hookId of [
    'xml-input',
    'xml-byte-count',
    'xml-syntax-badge',
    'xml-file-input',
    'btn-sample-380',
    'btn-sample-broken-erp',
    'btn-sample-reverse-charge',
    'btn-sample-381',
    'btn-sample-ubl',
    'btn-validate-xml',
    'btn-clear-xml',
    'btn-apply-autofix',
    'btn-export-json',
    'btn-export-html',
    'btn-copy-fixed-xml',
    'export-feedback',
    'inspector-verdict',
    'inspector-summary',
    'autofix-panel',
    'diag-filter-all',
    'diag-filter-fail',
    'diag-filter-pass',
    'inspector-diagnostics-body'
  ]) {
    assert.ok(indexIds.has(hookId), `docs/index.html: missing inspector hook #${hookId}`);
  }

  for (const file of HTML_FILES) {
    const html = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
    assert.match(
      html,
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="default-src 'none'; script-src 'self'; style-src 'self';/i,
      `docs/${file}: missing Strict CSP meta tag`
    );
  }

  const indexHtmlCta = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
  assert.ok(
    indexHtmlCta.includes('https://ngrey9.github.io/veristack-studio/#services'),
    'docs/index.html: missing VeriStack Studio #services Readiness Sprint CTA'
  );

  const disallowedHosts = new Set([
    ['example', 'com'].join('.'),
    ['euflow', 'example', 'com'].join('.'),
    ['yourstudio', 'com'].join('.'),
    ['polar', 'sh'].join('.')
  ]);

  for (const [file, { ids, refs }] of parsedByFile.entries()) {
    let localLinksCount = 0;

    for (const { attr, value } of refs) {
      assert.ok(!value.startsWith('http://'), `docs/${file}: insecure http:// link ${value}`);
      assert.ok(!value.startsWith('javascript:'), `docs/${file}: forbidden javascript: link ${value}`);
      assert.ok(!value.startsWith('/'), `docs/${file}: root-absolute path breaks /euflow-einvoice/ subpath: ${attr}="${value}"`);

      if (value.startsWith('mailto:')) {
        assert.match(value, /^mailto:nguyennhanqng123@gmail\.com(\?.*)?$/, `docs/${file}: unexpected mailto ${value}`);
        continue;
      }

      if (value.startsWith('https://')) {
        const u = new URL(value);
        if (u.hostname === 'buy.polar.sh') {
          assert.ok(
            ALLOWED_POLAR_URLS.has(value),
            `docs/${file}: unauthorized Polar.sh checkout URL ${value}`
          );
          continue;
        }
        if (u.hostname === ['polar', 'sh'].join('.')) {
          assert.equal(
            value,
            'https://polar.sh/ngrey9-studio/portal',
            `docs/${file}: only verified Polar.sh Customer Portal URL is permitted (${value})`
          );
          continue;
        }
        assert.ok(!disallowedHosts.has(u.hostname), `docs/${file}: unowned or disallowed host in ${attr}="${value}"`);
        continue;
      }

      if (value.startsWith('#')) {
        assert.ok(ids.has(value.slice(1)), `docs/${file}: broken in-page anchor ${value}`);
        continue;
      }

      assert.ok(value.startsWith('./'), `docs/${file}: local link must start with ./ (${attr}="${value}")`);
      localLinksCount += 1;

      const [targetWithDot, hash] = value.split('#');
      const targetRel = targetWithDot.slice(2);
      assert.ok(fs.existsSync(path.join(DOCS_DIR, targetRel)), `docs/${file}: broken local target ${value}`);
      if (hash && parsedByFile.has(targetRel)) {
        assert.ok(parsedByFile.get(targetRel).ids.has(hash), `docs/${file}: missing cross-page anchor ${value}`);
      }
    }

    assert.ok(localLinksCount >= 6, `docs/${file}: expected ./ local asset and legal portal links`);
  }
});

test('Zero raw HTML sinks, inline handlers/styles, external CDNs, trackers, or fake testimonials in docs/ & dashboard UI', () => {
  const forbiddenSinks = [
    new RegExp('\\b' + ['inner', 'HTML'].join('') + '\\b', 'i'),
    new RegExp('\\b' + ['outer', 'HTML'].join('') + '\\b', 'i'),
    new RegExp('\\b' + ['insertAdjacent', 'HTML'].join('') + '\\s*\\(', 'i'),
    /\bdocument\.write\s*\(/i,
    /\beval\s*\(/,
    /\bnew\s+Function\s*\(/
  ];

  const appJs = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');
  for (const sink of forbiddenSinks) {
    assert.doesNotMatch(appJs, sink, `docs/app.js matched forbidden sink ${sink}`);
  }

  const dashboardTs = fs.readFileSync(path.join(ROOT, 'src/server/ui/dashboard.ts'), 'utf8');
  for (const sink of forbiddenSinks) {
    assert.doesNotMatch(dashboardTs, sink, `src/server/ui/dashboard.ts matched forbidden sink ${sink}`);
  }
  assert.doesNotMatch(dashboardTs, /\bonclick\s*=/i, 'src/server/ui/dashboard.ts: inline onclick forbidden');

  const forbiddenCdn = [
    /fonts\.googleapis\.com/i,
    /fonts\.gstatic\.com/i,
    /cdnjs\.cloudflare\.com/i,
    /cdn\.jsdelivr\.net/i,
    /unpkg\.com/i,
    /googletagmanager\.com/i,
    /google-analytics\.com/i,
    /connect\.facebook\.net/i,
    /plausible\.io/i
  ];

  for (const file of ALL_DOCS_FILES) {
    const content = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
    for (const pat of forbiddenCdn) {
      assert.doesNotMatch(content, pat, `docs/${file}: matched external CDN/tracker ${pat}`);
    }
  }

  for (const file of HTML_FILES) {
    const html = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
    assert.doesNotMatch(html, /\bon[a-z]+\s*=/i, `docs/${file}: inline event handler forbidden`);
    assert.doesNotMatch(html, /\bstyle\s*=/i, `docs/${file}: inline style attribute forbidden`);
    assert.doesNotMatch(html, new RegExp('\\b' + ['inner', 'HTML'].join('') + '\\b', 'i'), `docs/${file}: forbidden HTML sink`);
    assert.doesNotMatch(html, /<script\b[^>]*src="https?:/i, `docs/${file}: external script forbidden`);
    assert.doesNotMatch(html, /<link\b[^>]*href="https?:/i, `docs/${file}: external stylesheet forbidden`);
  }

  const indexHtml = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
  for (const fakePattern of [
    /50\+\s*happy\s*clients/i,
    /100\+\s*clients\s*served/i,
    /trusted\s+by\s+fortune\s+500/i,
    /as\s+seen\s+in\s+forbes/i,
    /5\.0\/5\s*from\s*\d+\s*reviews/i,
    /client\s+testimonials/i
  ]) {
    assert.doesNotMatch(indexHtml, fakePattern, `docs/index.html: fabricated testimonial pattern ${fakePattern}`);
  }
});

test('Repository hygiene: zero local paths, placeholders, unowned domains, unauthorized Polar URLs, pro-pack leaks, or GH013 secrets', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'pro-pack')), false, 'Commercial pro-pack/ must never leak into public MIT repo');

  const files = listFilesRecursive(ROOT);
  const forbiddenPatterns = [
    new RegExp(['Make', 'Moneyv2'].join(''), 'i'),
    new RegExp(['C:', 'Users', ''].join('\\\\'), 'i'),
    new RegExp(['d:', 'projects', ''].join('\\\\'), 'i'),
    new RegExp(['tracks', '/'].join(''), 'i'),
    new RegExp('\\b' + ['Y', 'OUR_'].join('') + '[A-Z0-9_]+\\b'),
    new RegExp('\\b' + ['TO', 'DO'].join('') + '\\b'),
    new RegExp('\\b' + ['FIX', 'ME'].join('') + '\\b'),
    new RegExp('\\b' + ['T', 'BD'].join('') + '\\b'),
    new RegExp(['example', '\\.com'].join(''), 'i'),
    new RegExp(['sh', 'pat_'].join('') + '[A-Za-z0-9_]+'),
    new RegExp(['sh', 'pss_'].join('') + '[A-Za-z0-9_]+'),
    new RegExp(['sh', 'pca_'].join('') + '[A-Za-z0-9_]+'),
    new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{20,}'),
    new RegExp(['github', '_pat_'].join('') + '[A-Za-z0-9_]{20,}'),
    new RegExp(['AK', 'IA'].join('') + '[0-9A-Z]{16}'),
    new RegExp(['sk_', 'live_'].join('') + '[A-Za-z0-9]{16,}'),
    new RegExp(['Verifier', ' Audit #'].join(''), 'i')
  ];

  const polarUrlRe = /https:\/\/buy\.polar\.sh\/[A-Za-z0-9_-]+/g;
  for (const fullPath of files) {
    assert.ok(!fullPath.toLowerCase().endsWith('.zip'), `ZIP archive must not leak into public MIT repo: ${fullPath}`);
    if (path.basename(fullPath) === 'package-lock.json') continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    const rel = path.relative(ROOT, fullPath);
    for (const pat of forbiddenPatterns) {
      assert.doesNotMatch(content, pat, `${rel}: matched forbidden hygiene pattern ${pat}`);
    }
    for (const m of content.matchAll(polarUrlRe)) {
      assert.ok(
        ALLOWED_POLAR_URLS.has(m[0]),
        `${rel}: unauthorized Polar.sh checkout URL "${m[0]}" found`
      );
    }
  }

  const indexHtml = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
  const readmeMd = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const indexPolarSet = new Set([...indexHtml.matchAll(polarUrlRe)].map((m) => m[0]));
  const readmePolarSet = new Set([...readmeMd.matchAll(polarUrlRe)].map((m) => m[0]));
  assert.deepEqual(indexPolarSet, ALLOWED_POLAR_URLS, 'docs/index.html must contain exact 2/2 live Polar.sh checkout links');
  assert.deepEqual(readmePolarSet, ALLOWED_POLAR_URLS, 'README.md must contain exact 2/2 live Polar.sh checkout links');
  assert.ok(indexHtml.includes(EXPECTED_PRO_ZIP_SHA256), 'docs/index.html missing pinned euflow-einvoice-pro-v1.0.0.zip SHA-256');
  assert.ok(readmeMd.includes(EXPECTED_PRO_ZIP_SHA256), 'README.md missing pinned euflow-einvoice-pro-v1.0.0.zip SHA-256');
  assert.ok(indexHtml.includes('euflow-einvoice-pro-v1.0.0.zip'), 'docs/index.html missing Pro ZIP filename');
  assert.ok(indexHtml.includes('223,359 B'), 'docs/index.html missing Pro ZIP byte size');

  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.ok(license.includes('MIT License'), 'LICENSE missing MIT header');
  assert.ok(license.includes('2026 Nguyen Thanh Nhan / VeriStack Studio'), 'LICENSE missing copyright holder');

  for (const rel of [
    'README.md',
    'docs/index.html',
    'docs/privacy.html',
    'docs/terms.html',
    'docs/refund.html',
    'docs/support.html'
  ]) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(text.includes('Nguyen Thanh Nhan'), `${rel}: missing maintainer name`);
    assert.ok(text.includes('nguyennhanqng123@gmail.com'), `${rel}: missing real email`);
    assert.ok(text.includes('https://github.com/NGrey9/euflow-einvoice'), `${rel}: missing repo URL`);
    assert.ok(text.includes('https://ngrey9.github.io/veristack-studio/'), `${rel}: missing studio URL`);
  }
});

test('docs/app.js Client-Side XRechnung 3.0.2 / EN 16931 Inspector validates samples, catches 1-cent / Leitweg / AE faults, and matches core engine', async () => {
  const inspector = loadBrowserInspector();

  // 1. Sample 380 Commercial Invoice (mixed 19% + 7% + Leitweg-ID Mod 97-10 + IBAN Mod-97)
  const r380 = inspector.inspectCiiXml(inspector.SAMPLE_INVOICE_380_XML);
  assert.equal(r380.valid, true, `Sample 380 should pass: ${JSON.stringify(r380.errors)}`);
  assert.equal(r380.summary.profile, 'XRECHNUNG_3_0');
  assert.equal(r380.summary.typeCode, '380');
  assert.equal(r380.summary.buyerReference, '04011000-1234512345-06');
  assert.equal(r380.summary.ibanValid, true);
  assert.equal(r380.summary.totals.taxBasisTotal, '315.87');
  assert.equal(r380.summary.totals.taxTotal, '52.82');
  assert.equal(r380.summary.totals.grandTotal, '368.69');

  // 2. Sample 381 Credit Note (DE -> FR Reverse Charge AE + BT-25 preceding ref)
  const r381 = inspector.inspectCiiXml(inspector.SAMPLE_CREDIT_NOTE_381_XML);
  assert.equal(r381.valid, true, `Sample 381 should pass: ${JSON.stringify(r381.errors)}`);
  assert.equal(r381.summary.typeCode, '381');
  assert.equal(r381.summary.precedingInvoiceNumber, 'RE-2026-000018');
  assert.equal(r381.summary.reverseChargeDetected, true);
  assert.equal(r381.summary.buyerVatId, 'FR40303265045');
  assert.equal(r381.summary.totals.grandTotal, '250.00');

  // 3. 1-cent arithmetic tampering caught by BR-CO-15
  const tamperedCent = inspector.SAMPLE_INVOICE_380_XML.replace(
    '<ram:GrandTotalAmount>368.69</ram:GrandTotalAmount>',
    '<ram:GrandTotalAmount>368.70</ram:GrandTotalAmount>'
  );
  const rCent = inspector.inspectCiiXml(tamperedCent);
  assert.equal(rCent.valid, false);
  assert.ok(rCent.errors.some((e) => e.code === 'BR-CO-15'));

  // 4. Invalid KoSIT Leitweg-ID check digit caught by BR-DE-15-LEITWEG
  const badLeitweg = inspector.SAMPLE_INVOICE_380_XML.replace(
    '04011000-1234512345-06',
    '04011000-1234512345-99'
  );
  const rLw = inspector.inspectCiiXml(badLeitweg);
  assert.equal(rLw.valid, false);
  assert.ok(rLw.errors.some((e) => e.code === 'BR-DE-15-LEITWEG'));

  // 5. Missing Buyer VAT ID on Reverse Charge (AE) caught by BR-AE-02
  const noBuyerVat = inspector.SAMPLE_CREDIT_NOTE_381_XML.replace(
    '<ram:ID schemeID="VA">FR40303265045</ram:ID>',
    ''
  );
  const rAe = inspector.inspectCiiXml(noBuyerVat);
  assert.equal(rAe.valid, false);
  assert.ok(rAe.errors.some((e) => e.code === 'BR-AE-02'));

  // 6. Malformed XML caught cleanly
  const rMalformed = inspector.inspectCiiXml('<rsm:CrossIndustryInvoice><broken></rsm:CrossIndustryInvoice>');
  assert.equal(rMalformed.valid, false);
  assert.ok(rMalformed.errors.some((e) => e.code === 'XML-SYNTAX'));

  // 7. Cross-verify both browser samples against compiled core TypeScript validator if dist/ is built
  const distValidatorPath = path.join(ROOT, 'dist', 'einvoice', 'validator.js');
  if (fs.existsSync(distValidatorPath)) {
    const coreValidator = await import(pathToFileURL(distValidatorPath).href);
    assert.equal(coreValidator.validateCiiXml(inspector.SAMPLE_INVOICE_380_XML).valid, true);
    assert.equal(coreValidator.validateCiiXml(inspector.SAMPLE_CREDIT_NOTE_381_XML).valid, true);
  }
});

test('docs/app.js v1.1.0 Workbench validates all 3 enterprise presets, UBL 2.1, Auto-Fix Diffs, and XSS-safe Audit Reports', () => {
  const wb = loadBrowserInspector();
  assert.equal(wb.WORKBENCH_VERSION, '1.1.0');

  // Preset 1: Valid XRechnung 3.0.2 -> 100/100, 0 errors, no patches needed
  const p1 = wb.inspectInvoiceXml(wb.SAMPLE_INVOICE_380_XML);
  assert.equal(p1.valid, true);
  assert.equal(p1.complianceScore, 100);
  assert.equal(p1.errors.length, 0);
  assert.equal(p1.remediationPlan.available, false);

  // Preset 2: Broken Legacy ERP Invoice -> catches BR-DE-15, BR-CO-10, BR-S-08, BR-CO-17, BR-DE-17
  const p2 = wb.inspectInvoiceXml(wb.SAMPLE_BROKEN_LEGACY_ERP_XML);
  assert.equal(p2.valid, false);
  const p2Codes = new Set(p2.errors.map((e) => e.code));
  for (const expectedRule of ['BR-DE-15', 'BR-CO-10', 'BR-S-08', 'BR-CO-17', 'BR-DE-17']) {
    assert.ok(p2Codes.has(expectedRule), `Preset 2 must catch ${expectedRule}; got ${[...p2Codes].join(', ')}`);
  }
  assert.equal(p2.remediationPlan.available, true);
  assert.ok(p2.remediationPlan.patchCount >= 4);
  const p2Fixed = wb.inspectInvoiceXml(p2.remediationPlan.patchedXml);
  assert.equal(p2Fixed.valid, true, `Auto-Fixed Preset 2 should pass 100%: ${JSON.stringify(p2Fixed.errors)}`);
  assert.equal(p2Fixed.complianceScore, 100);

  // Preset 3: Defective Cross-Border Reverse-Charge AE -> catches BR-AE-02 & BR-AE-10, auto-fixes to PASS
  const p3 = wb.inspectInvoiceXml(wb.SAMPLE_REVERSE_CHARGE_DEFECTIVE_XML);
  assert.equal(p3.valid, false);
  const p3Codes = new Set(p3.errors.map((e) => e.code));
  assert.ok(p3Codes.has('BR-AE-02'), 'Preset 3 must catch missing Buyer VAT ID (BR-AE-02)');
  assert.ok(p3Codes.has('BR-AE-10'), 'Preset 3 must catch missing Reverse Charge exemption reason (BR-AE-10)');
  assert.equal(p3.remediationPlan.available, true);
  const p3Fixed = wb.inspectInvoiceXml(p3.remediationPlan.patchedXml);
  assert.equal(p3Fixed.valid, true, `Auto-Fixed Preset 3 should pass 100%: ${JSON.stringify(p3Fixed.errors)}`);

  // OASIS UBL 2.1 XRechnung 3.0.2 validation
  const ubl = wb.inspectInvoiceXml(wb.SAMPLE_UBL_21_INVOICE_XML);
  assert.equal(ubl.valid, true, `UBL 2.1 sample should pass: ${JSON.stringify(ubl.errors)}`);
  assert.equal(ubl.syntax, 'UBL_2_1');
  assert.equal(ubl.summary.profile, 'XRECHNUNG_3_0');
  assert.equal(ubl.summary.totals.grandTotal, '1428.00');

  // Executive Audit Report (JSON + Printable HTML) escapes XSS payloads completely
  const xssPayload = wb.SAMPLE_BROKEN_LEGACY_ERP_XML.replace(
    'ERP-2026-08914',
    'ERP-&lt;img src=x onerror=window.__xss=1&gt;'
  );
  const xssRes = wb.inspectInvoiceXml(xssPayload);
  const reportJson = wb.buildAuditReportJson(xssRes, '2026-12-26T00:00:00.000Z');
  assert.equal(reportJson.version, '1.1.0');
  assert.equal(reportJson.advisory.url, 'https://ngrey9.github.io/veristack-studio/#services');

  const reportHtml = wb.buildAuditReportHtml(xssRes, '2026-12-26T00:00:00.000Z');
  assert.ok(!reportHtml.includes('<img src=x'), 'Printable HTML report must escape <img tags');
  assert.ok(reportHtml.includes('&lt;img src=x onerror=window.__xss=1&gt;'), 'Escaped XSS payload should render as inert text');
  assert.ok(reportHtml.includes("default-src 'none'"), 'Printable HTML report must embed strict CSP');
});
