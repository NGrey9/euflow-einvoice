/**
 * Shopify Polaris-styled Admin Dashboard for EUFlow E-Invoice.
 * Self-contained HTML/CSS/JS (zero external CDN requirements; zero raw HTML DOM sinks;
 * works embedded inside Shopify Admin or standalone).
 */
export function renderPolarisDashboardHtml(defaultShopDomain: string): string {
  const escapedShop = defaultShopDomain.replace(/[<>"'&]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>EUFlow E-Invoice — EN 16931 / ZUGFeRD 2.3 / XRechnung Shopify App</title>
  <style>
    :root {
      --p-bg: #f1f2f4;
      --p-surface: #ffffff;
      --p-surface-subdued: #f6f6f7;
      --p-border: #e1e3e5;
      --p-border-strong: #c9cccf;
      --p-text: #202223;
      --p-text-subdued: #6d7175;
      --p-primary: #008060;
      --p-primary-hover: #006e52;
      --p-dark-btn: #1f2124;
      --p-success-bg: #aee9d1;
      --p-success-text: #0c5132;
      --p-info-bg: #cde6fe;
      --p-info-text: #004c8c;
      --p-warn-bg: #ffd79d;
      --p-warn-text: #6a4400;
      --p-critical-bg: #fed3d1;
      --p-critical-text: #8e1f0b;
      --p-radius: 12px;
      --p-shadow: 0 1px 0 rgba(22, 29, 37, 0.05), 0 1px 3px rgba(22, 29, 37, 0.08);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "San Francisco", "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
      background: var(--p-bg);
      color: var(--p-text);
      font-size: 14px;
      line-height: 1.5;
    }
    .topbar {
      background: #1a1c1e;
      color: #fff;
      padding: 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.01em;
    }
    .brand-mark {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: var(--p-primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 13px;
    }
    .topbar-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      color: #b5b9be;
    }
    .pill-live {
      background: rgba(0, 128, 96, 0.25);
      color: #6ee7b7;
      border: 1px solid rgba(110, 231, 183, 0.35);
      padding: 3px 10px;
      border-radius: 999px;
      font-weight: 600;
    }
    .page {
      max-width: 1180px;
      margin: 20px auto 48px;
      padding: 0 20px;
    }
    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 18px;
      flex-wrap: wrap;
    }
    .page-title {
      margin: 0;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .page-subtitle {
      margin: 4px 0 0;
      color: var(--p-text-subdued);
      font-size: 13px;
    }
    .tabs {
      display: flex;
      gap: 6px;
      border-bottom: 1px solid var(--p-border);
      margin-bottom: 20px;
      flex-wrap: wrap;
    }
    .tab-btn {
      background: transparent;
      border: none;
      border-bottom: 3px solid transparent;
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 600;
      color: var(--p-text-subdued);
      cursor: pointer;
    }
    .tab-btn.active {
      color: var(--p-text);
      border-bottom-color: var(--p-primary);
    }
    .tab-panel { display: none; }
    .tab-panel.active { display: block; }
    .grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--p-surface);
      border: 1px solid var(--p-border);
      border-radius: var(--p-radius);
      box-shadow: var(--p-shadow);
      padding: 18px 20px;
      margin-bottom: 16px;
    }
    .card h2 {
      margin: 0 0 6px;
      font-size: 15px;
      font-weight: 700;
    }
    .card p.desc {
      margin: 0 0 14px;
      color: var(--p-text-subdued);
      font-size: 13px;
    }
    .card-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
      flex-wrap: wrap;
      gap: 10px;
    }
    .desc-tight { margin-bottom: 0; }
    .select-auto { width: auto; }
    .table-scroll { overflow-x: auto; }
    .table-empty {
      text-align: center;
      color: var(--p-text-subdued);
      padding: 24px;
    }
    .subdued-mono {
      color: var(--p-text-subdued);
    }
    .chain-ok { color: #008060; }
    .chain-alert { color: #b91c1c; }
    .result-pre {
      margin-top: 12px;
      background: #f6f6f7;
      padding: 10px;
      border-radius: 8px;
      overflow: auto;
      display: none;
    }
    .result-pre.visible { display: block; }
    .divider {
      border: none;
      border-top: 1px solid var(--p-border);
      margin: 18px 0;
    }
    .action-top { margin-top: 8px; }
    .metric-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--p-text-subdued);
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .metric-val {
      font-size: 26px;
      font-weight: 700;
      margin: 6px 0 4px;
    }
    .metric-sub {
      font-size: 12px;
      color: var(--p-text-subdued);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-success { background: var(--p-success-bg); color: var(--p-success-text); }
    .badge-info { background: var(--p-info-bg); color: var(--p-info-text); }
    .badge-warn { background: var(--p-warn-bg); color: var(--p-warn-text); }
    .badge-critical { background: var(--p-critical-bg); color: var(--p-critical-text); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--p-border-strong);
      background: #fff;
      color: var(--p-text);
      text-decoration: none;
    }
    .btn:hover { background: var(--p-surface-subdued); }
    .btn-primary {
      background: var(--p-primary);
      border-color: var(--p-primary);
      color: #fff;
    }
    .btn-primary:hover { background: var(--p-primary-hover); }
    .btn-dark {
      background: var(--p-dark-btn);
      border-color: var(--p-dark-btn);
      color: #fff;
    }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .btn-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 10px 10px;
      border-bottom: 1px solid var(--p-border);
      vertical-align: middle;
    }
    th {
      font-size: 12px;
      color: var(--p-text-subdued);
      font-weight: 600;
      background: var(--p-surface-subdued);
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin-bottom: 14px;
    }
    label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 4px;
      color: var(--p-text);
    }
    input, select, textarea {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid var(--p-border-strong);
      border-radius: 8px;
      font-size: 13px;
      font-family: inherit;
      background: #fff;
    }
    textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; min-height: 110px; }
    .banner {
      padding: 12px 14px;
      border-radius: 10px;
      margin-bottom: 14px;
      font-size: 13px;
      border: 1px solid transparent;
    }
    .banner-success { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
    .banner-error { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
    .banner-info { background: #eff6ff; border-color: #93c5fd; color: #1e40af; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: #1a1c1e;
      color: #fff;
      padding: 11px 16px;
      border-radius: 9px;
      font-size: 13px;
      box-shadow: 0 10px 25px rgba(0,0,0,0.2);
      display: none;
      z-index: 999;
    }
    .toast.visible { display: block; }
    .plan-card {
      border: 1px solid var(--p-border);
      border-radius: 10px;
      padding: 14px;
      background: var(--p-surface-subdued);
    }
    .plan-card.current {
      border-color: var(--p-primary);
      background: #f0fdf8;
    }
    .plan-title { margin: 0 0 4px; }
    .plan-price {
      font-size: 24px;
      font-weight: 800;
      margin: 6px 0;
    }
    .plan-unit {
      font-size: 13px;
      font-weight: 400;
      color: var(--p-text-subdued);
    }
    .plan-tagline {
      font-size: 12px;
      color: var(--p-text-subdued);
      min-height: 46px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark">EU</span>
      <span>EUFlow E-Invoice</span>
      <span class="pill-live">EN 16931 · ZUGFeRD 2.3 · XRechnung 3.0.2</span>
    </div>
    <div class="topbar-meta">
      <span>Shop: <strong id="activeShopLabel">${escapedShop}</strong></span>
      <span>·</span>
      <span>DE 2027 Mandate Ready</span>
    </div>
  </header>

  <main class="page">
    <div class="page-header">
      <div>
        <h1 class="page-title">EU B2B E-Invoicing &amp; GoBD Compliance</h1>
        <p class="page-subtitle">Gapless GoBD sequential ledger · Zero quota on cancelled/draft orders · PDF/A-3 Factur-X · DATEV EXTF</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" id="btnVerifyChain">Verify GoBD Hash Chain</button>
        <button type="button" class="btn btn-primary" id="btnOpenGenerator">+ Create Test E-Invoice</button>
      </div>
    </div>

    <div id="globalBanner"></div>

    <nav class="tabs" id="dashboardTabs">
      <button type="button" class="tab-btn active" data-tab="invoices">Invoices &amp; Credit Notes</button>
      <button type="button" class="tab-btn" data-tab="generator">Live Test &amp; VIES / XML Tools</button>
      <button type="button" class="tab-btn" data-tab="datev">DATEV EXTF Export</button>
      <button type="button" class="tab-btn" data-tab="settings">German / EU Seller Settings</button>
      <button type="button" class="tab-btn" data-tab="billing">Plans &amp; Shopify Billing</button>
    </nav>

    <!-- KPI Row -->
    <section class="grid-3">
      <div class="card">
        <div class="metric-label">Valid EN 16931 Docs (This Month)</div>
        <div class="metric-val" id="kpiBillable">0</div>
        <div class="metric-sub" id="kpiQuotaNote">Loading quota...</div>
      </div>
      <div class="card">
        <div class="metric-label">Cancelled / Draft / Test Skipped</div>
        <div class="metric-val" id="kpiSkipped">0</div>
        <div class="metric-sub"><span class="badge badge-success">0 counted toward quota</span></div>
      </div>
      <div class="card">
        <div class="metric-label">GoBD Ledger Integrity</div>
        <div class="metric-val" id="kpiChainStatus">Verified</div>
        <div class="metric-sub mono" id="kpiChainHash">GENESIS</div>
      </div>
    </section>

    <!-- TAB 1: Invoices & Credit Notes -->
    <section id="tab-invoices" class="tab-panel active">
      <div class="card">
        <div class="card-toolbar">
          <div>
            <h2>Immutable GoBD Invoice &amp; Credit Note Ledger</h2>
            <p class="desc desc-tight">Every finalized document passes EN 16931 validation before receiving a gapless sequential number.</p>
          </div>
          <div class="btn-row">
            <select id="pdfLangPicker" class="select-auto">
              <option value="de">PDF Lang: Deutsch (DE)</option>
              <option value="fr">PDF Lang: Français (FR)</option>
              <option value="en">PDF Lang: English (EN)</option>
            </select>
            <button type="button" class="btn btn-sm" id="btnRefreshDashboard">Refresh</button>
          </div>
        </div>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Document #</th>
                <th>Type</th>
                <th>Date</th>
                <th>Buyer / VAT ID</th>
                <th>Tax Regime</th>
                <th>Gross Total</th>
                <th>Status</th>
                <th>Downloads &amp; Actions</th>
              </tr>
            </thead>
            <tbody id="invoiceTableBody">
              <tr><td colspan="8" class="table-empty">Loading invoices...</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- TAB 2: Live Test Generator & VIES/XML Tools -->
    <section id="tab-generator" class="tab-panel">
      <div class="grid-2">
        <div class="card">
          <h2>Test EN 16931 E-Invoice Generator</h2>
          <p class="desc">Creates a real sequential GoBD invoice (XRechnung 3.0.2 + ZUGFeRD 2.3 PDF/A-3) right in your SQLite ledger.</p>
          <div class="form-grid">
            <div>
              <label for="testScenario">Scenario Preset</label>
              <select id="testScenario">
                <option value="DE_DOMESTIC">Germany B2B Domestic (19% VAT · Category S)</option>
                <option value="DE_B2G_LEITWEG">Germany B2G Public Sector (Leitweg-ID · 19% VAT)</option>
                <option value="EU_REVERSE_CHARGE">DE → FR EU B2B Reverse Charge (0% VAT · Category AE)</option>
                <option value="EU_INTRA_GOODS">DE → NL Intra-Community Goods (0% VAT · Category K)</option>
              </select>
            </div>
            <div>
              <label for="testLang">PDF Presentation Language</label>
              <select id="testLang">
                <option value="de">Deutsch (DE)</option>
                <option value="fr">Français (FR)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>
            <div>
              <label for="testBuyerName">Buyer Company Name</label>
              <input id="testBuyerName" value="Bavaria Tech Solutions GmbH" />
            </div>
            <div>
              <label for="testBuyerCountry">Buyer Country (ISO-2)</label>
              <input id="testBuyerCountry" value="DE" />
            </div>
            <div>
              <label for="testBuyerVat">Buyer VAT ID (Optional / Required for AE/K)</label>
              <input id="testBuyerVat" value="DE298765432" />
            </div>
            <div>
              <label for="testBuyerRef">Buyer Reference / Leitweg-ID (BT-10)</label>
              <input id="testBuyerRef" value="PO-2026-8841" />
            </div>
            <div>
              <label for="testItemName">Line Item Description</label>
              <input id="testItemName" value="Industrial Smart Sensor Kit Pro" />
            </div>
            <div>
              <label for="testItemPrice">Net Unit Price (EUR)</label>
              <input id="testItemPrice" type="number" step="0.01" value="249.50" />
            </div>
            <div>
              <label for="testItemQty">Quantity</label>
              <input id="testItemQty" type="number" min="1" value="2" />
            </div>
          </div>
          <button type="button" class="btn btn-primary" id="btnCreateTestInvoice">Generate Validated E-Invoice</button>
        </div>

        <div class="card">
          <h2>Live EU VIES VAT Validator</h2>
          <p class="desc">Validates EU-27 VAT ID structure &amp; checks European Commission VIES with safe compliance fallback.</p>
          <div class="form-grid">
            <div>
              <label for="viesInput">EU VAT ID (e.g. DE312456789, FR40303265045, NL123456789B01)</label>
              <input id="viesInput" value="FR40303265045" />
            </div>
          </div>
          <button type="button" class="btn btn-dark" id="btnRunVies">Validate EU VAT ID</button>
          <pre id="viesResult" class="mono result-pre"></pre>

          <hr class="divider" />
          <h2>Independent EN 16931 / XRechnung XML Validator</h2>
          <p class="desc">Paste any CII XML to verify XSD order, BR-DE rules &amp; exact cent totals.</p>
          <textarea id="xmlToValidate" placeholder="Paste &lt;rsm:CrossIndustryInvoice&gt; XML here..."></textarea>
          <div class="action-top">
            <button type="button" class="btn" id="btnRunXmlValidator">Validate EN 16931 XML</button>
          </div>
          <pre id="xmlValResult" class="mono result-pre"></pre>
        </div>
      </div>
    </section>

    <!-- TAB 3: DATEV EXTF Export -->
    <section id="tab-datev" class="tab-panel">
      <div class="card">
        <h2>DATEV EXTF Buchungsstapel Export (Steuerberater Ready)</h2>
        <p class="desc">Generates official German DATEV EXTF v700 CSV with SKR03/SKR04 revenue accounts, BU-Schlüssel (3, 2, 41, 94, 40), and Soll/Haben Credit Note bookings.</p>
        <div class="form-grid">
          <div>
            <label for="datevChart">Chart of Accounts (Kontenrahmen)</label>
            <select id="datevChart">
              <option value="SKR03">SKR03 (8400 / 8300 / 8125 / 8336)</option>
              <option value="SKR04">SKR04 (4400 / 4300 / 4125 / 4336)</option>
            </select>
          </div>
          <div>
            <label for="datevFrom">From Date (YYYY-MM-DD)</label>
            <input id="datevFrom" type="date" value="2026-01-01" />
          </div>
          <div>
            <label for="datevTo">To Date (YYYY-MM-DD)</label>
            <input id="datevTo" type="date" value="2026-12-31" />
          </div>
        </div>
        <button type="button" class="btn btn-primary" id="btnDownloadDatev">Download DATEV EXTF CSV</button>
      </div>
    </section>

    <!-- TAB 4: Seller Settings -->
    <section id="tab-settings" class="tab-panel">
      <div class="card">
        <h2>German / EU Legal Seller Configuration (BT-27..BT-43 &amp; SEPA BG-16)</h2>
        <p class="desc">Embedded into every XRechnung 3.0.2 XML, ZUGFeRD 2.3 PDF/A-3, and DATEV export.</p>
        <div class="form-grid">
          <div><label for="setCompanyName">Legal Company Name (BT-27)</label><input id="setCompanyName" /></div>
          <div><label for="setVatId">EU VAT ID / USt-IdNr. (BT-31)</label><input id="setVatId" /></div>
          <div><label for="setTaxId">German Steuernummer (BT-32)</label><input id="setTaxId" /></div>
          <div><label for="setRegId">Handelsregister / Legal Reg (BT-30)</label><input id="setRegId" /></div>
          <div><label for="setStreet">Street Address (BT-35)</label><input id="setStreet" /></div>
          <div><label for="setZip">Postal Code (BT-38)</label><input id="setZip" /></div>
          <div><label for="setCity">City (BT-37)</label><input id="setCity" /></div>
          <div><label for="setCountry">Country ISO-2 (BT-40)</label><input id="setCountry" /></div>
          <div><label for="setContactName">Contact Name (BT-41 · BR-DE-2)</label><input id="setContactName" /></div>
          <div><label for="setContactPhone">Contact Phone (BT-42 · BR-DE-2)</label><input id="setContactPhone" /></div>
          <div><label for="setContactEmail">Contact Email (BT-43 / BT-34)</label><input id="setContactEmail" /></div>
          <div><label for="setIban">SEPA IBAN (BT-84)</label><input id="setIban" /></div>
          <div><label for="setBic">SEPA BIC (BT-86)</label><input id="setBic" /></div>
          <div><label for="setInvPrefix">Invoice Prefix</label><input id="setInvPrefix" /></div>
          <div><label for="setCnPrefix">Credit Note Prefix</label><input id="setCnPrefix" /></div>
          <div>
            <label for="setChart">Default Chart of Accounts</label>
            <select id="setChart"><option value="SKR03">SKR03</option><option value="SKR04">SKR04</option></select>
          </div>
          <div><label for="setBerater">DATEV Beraternummer</label><input id="setBerater" type="number" /></div>
          <div><label for="setMandant">DATEV Mandantennummer</label><input id="setMandant" type="number" /></div>
        </div>
        <button type="button" class="btn btn-primary" id="btnSaveSettings">Save Legal Configuration</button>
      </div>
    </section>

    <!-- TAB 5: Billing & Plans -->
    <section id="tab-billing" class="tab-panel">
      <div class="card">
        <h2>Zero-Gouging Shopify Billing Plans (0% Revenue Share up to $1M)</h2>
        <p class="desc">Cancelled, draft, and test Shopify orders are NEVER counted toward your monthly quota.</p>
        <div class="grid-3" id="planCards"></div>
      </div>
    </section>
  </main>

  <div class="toast" id="toast"></div>

  <script>
    const params = new URLSearchParams(window.location.search);
    const SHOP = params.get('shop') || '${escapedShop}';
    document.getElementById('activeShopLabel').textContent = SHOP;
    let currentShopData = null;

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    }

    function showToast(msg) {
      const toastEl = document.getElementById('toast');
      toastEl.textContent = String(msg ?? '');
      toastEl.classList.add('visible');
      setTimeout(() => { toastEl.classList.remove('visible'); }, 3500);
    }

    function showBannerNodes(type, children) {
      const allowedType = (type === 'success' || type === 'error' || type === 'info') ? type : 'info';
      const box = el('div', 'banner banner-' + allowedType);
      for (const child of children) {
        box.append(typeof child === 'string' ? document.createTextNode(child) : child);
      }
      document.getElementById('globalBanner').replaceChildren(box);
    }

    function showBannerText(type, text) {
      showBannerNodes(type, [String(text ?? '')]);
    }

    function switchTab(tabId) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tabId));
    }

    function fmtEur(cents, cur) {
      return (cents / 100).toFixed(2) + ' ' + (cur || 'EUR');
    }

    async function loadDashboard() {
      const [shopRes, invRes] = await Promise.all([
        fetch('/api/shop?shop=' + encodeURIComponent(SHOP)).then(r => r.json()),
        fetch('/api/invoices?shop=' + encodeURIComponent(SHOP)).then(r => r.json()),
      ]);
      currentShopData = shopRes;

      // KPIs
      document.getElementById('kpiBillable').textContent = String(shopRes.usage.billableDocsCount);
      document.getElementById('kpiSkipped').textContent = String(shopRes.usage.nonBillableSkippedCount);
      const limitTxt = shopRes.quota.remainingDocs === null
        ? 'Unlimited (' + shopRes.quota.plan.name + ')'
        : shopRes.quota.remainingDocs + ' remaining on ' + shopRes.quota.plan.name;
      document.getElementById('kpiQuotaNote').textContent = limitTxt;

      const chainEl = document.getElementById('kpiChainStatus');
      const chainBadge = shopRes.auditChain.valid
        ? el('span', 'chain-ok', 'Verified (' + Number(shopRes.auditChain.totalRecords || 0) + ' docs)')
        : el('span', 'chain-alert', 'Tamper Alert!');
      chainEl.replaceChildren(chainBadge);
      document.getElementById('kpiChainHash').textContent =
        'Head: ' + (shopRes.auditChain.latestHash || 'GENESIS').slice(0, 28) + '...';

      // Populate settings form
      const s = shopRes.shop;
      document.getElementById('setCompanyName').value = s.seller.name || '';
      document.getElementById('setVatId').value = s.seller.vatId || '';
      document.getElementById('setTaxId').value = s.seller.taxRegistrationId || '';
      document.getElementById('setRegId').value = s.seller.legalRegistrationId || '';
      document.getElementById('setStreet').value = s.seller.address.line1 || '';
      document.getElementById('setZip').value = s.seller.address.postalCode || '';
      document.getElementById('setCity').value = s.seller.address.city || '';
      document.getElementById('setCountry').value = s.seller.address.countryCode || 'DE';
      document.getElementById('setContactName').value = s.seller.contact.name || '';
      document.getElementById('setContactPhone').value = s.seller.contact.phone || '';
      document.getElementById('setContactEmail').value = s.seller.contact.email || '';
      document.getElementById('setIban').value = s.iban || '';
      document.getElementById('setBic').value = s.bic || '';
      document.getElementById('setInvPrefix').value = s.invoicePrefix || 'RE';
      document.getElementById('setCnPrefix').value = s.creditNotePrefix || 'GS';
      document.getElementById('setChart').value = s.chartOfAccounts || 'SKR03';
      document.getElementById('setBerater').value = s.datevConsultantNumber || 123456;
      document.getElementById('setMandant').value = s.datevClientNumber || 10001;
      document.getElementById('datevChart').value = s.chartOfAccounts || 'SKR03';

      // Render invoices table strictly via safe DOM nodes
      const tbody = document.getElementById('invoiceTableBody');
      const lang = encodeURIComponent(document.getElementById('pdfLangPicker').value);
      if (!invRes.invoices || invRes.invoices.length === 0) {
        const emptyRow = el('tr');
        const emptyCell = el('td', 'table-empty');
        emptyCell.colSpan = 8;
        emptyCell.append(
          document.createTextNode('No invoices issued yet. Click '),
          el('strong', '', '+ Create Test E-Invoice'),
          document.createTextNode(' to generate your first EN 16931 document!')
        );
        emptyRow.append(emptyCell);
        tbody.replaceChildren(emptyRow);
      } else {
        const rows = invRes.invoices.map(inv => {
          const safeIdUrl = encodeURIComponent(String(inv.id || ''));
          const tr = el('tr');

          const tdNum = el('td', 'mono');
          tdNum.append(el('strong', '', inv.invoiceNumber));
          tr.append(tdNum);

          const tdType = el('td');
          tdType.append(
            inv.typeCode === '381'
              ? el('span', 'badge badge-warn', '381 Credit Note')
              : el('span', 'badge badge-info', '380 Invoice')
          );
          tr.append(tdType);

          tr.append(el('td', '', inv.issueDate));

          const tdBuyer = el('td');
          tdBuyer.append(document.createTextNode(String(inv.buyerName ?? '')));
          if (inv.buyerVatId) {
            tdBuyer.append(el('div', 'mono subdued-mono', inv.buyerVatId));
          }
          tr.append(tdBuyer);

          const tdRegime = el('td');
          const regimeClass = inv.taxRegime === 'REVERSE_CHARGE' || inv.taxRegime === 'INTRA_COMMUNITY'
            ? 'badge badge-info'
            : 'badge badge-success';
          tdRegime.append(el('span', regimeClass, inv.taxRegime));
          tr.append(tdRegime);

          const tdTotal = el('td');
          tdTotal.append(el('strong', '', fmtEur(inv.grossTotalCents, inv.currency)));
          tr.append(tdTotal);

          const tdStatus = el('td');
          tdStatus.append(el('span', 'badge badge-success', 'Validated EN 16931'));
          tr.append(tdStatus);

          const tdActions = el('td', 'btn-row');
          const xmlLink = el('a', 'btn btn-sm', 'XRechnung XML');
          xmlLink.href = '/api/invoices/' + safeIdUrl + '/xrechnung.xml';
          xmlLink.target = '_blank';
          xmlLink.rel = 'noopener';
          tdActions.append(xmlLink);

          const pdfLink = el('a', 'btn btn-sm btn-primary', 'ZUGFeRD PDF/A-3');
          pdfLink.href = '/api/invoices/' + safeIdUrl + '/zugferd.pdf?lang=' + lang;
          pdfLink.target = '_blank';
          pdfLink.rel = 'noopener';
          tdActions.append(pdfLink);

          if (inv.typeCode === '380') {
            const cnBtn = el('button', 'btn btn-sm', 'Refund (381)');
            cnBtn.type = 'button';
            cnBtn.setAttribute('data-credit-note-id', String(inv.id || ''));
            tdActions.append(cnBtn);
          }

          tr.append(tdActions);
          return tr;
        });
        tbody.replaceChildren(...rows);
      }

      // Render plan cards via safe DOM nodes + event delegation
      const plans = shopRes.plans;
      const cards = Object.values(plans).map(p => {
        const isCurrent = p.id === s.plan;
        const safePrice = Number(p.priceUsdMonthly || 0);
        const card = el('div', 'plan-card' + (isCurrent ? ' current' : ''));
        card.append(el('h3', 'plan-title', p.name));

        const priceBox = el('div', 'plan-price', '$' + safePrice);
        priceBox.append(el('span', 'plan-unit', '/month'));
        card.append(priceBox);

        card.append(el('p', 'plan-tagline', p.tagline));

        if (isCurrent) {
          card.append(el('span', 'badge badge-success', 'Current Plan'));
        } else if (p.id === 'free') {
          const btn = el('button', 'btn btn-sm', 'Switch to Free');
          btn.type = 'button';
          btn.setAttribute('data-activate-plan', 'free');
          card.append(btn);
        } else {
          const btn = el('button', 'btn btn-sm btn-primary', 'Subscribe via Shopify Billing ($' + safePrice + '/mo)');
          btn.type = 'button';
          btn.setAttribute('data-upgrade-plan', String(p.id || ''));
          card.append(btn);
        }
        return card;
      });
      document.getElementById('planCards').replaceChildren(...cards);
    }

    function applyScenarioPreset() {
      const preset = document.getElementById('testScenario').value;
      if (preset === 'DE_DOMESTIC') {
        document.getElementById('testBuyerName').value = 'Bavaria Tech Solutions GmbH';
        document.getElementById('testBuyerCountry').value = 'DE';
        document.getElementById('testBuyerVat').value = 'DE298765432';
        document.getElementById('testBuyerRef').value = 'PO-2026-8841';
        document.getElementById('testLang').value = 'de';
      } else if (preset === 'DE_B2G_LEITWEG') {
        document.getElementById('testBuyerName').value = 'Bundesamt für Digitalisierung Berlin';
        document.getElementById('testBuyerCountry').value = 'DE';
        document.getElementById('testBuyerVat').value = 'DE111222333';
        document.getElementById('testBuyerRef').value = '04011000-1234512345-06';
        document.getElementById('testLang').value = 'de';
      } else if (preset === 'EU_REVERSE_CHARGE') {
        document.getElementById('testBuyerName').value = 'Atelier Lumière SAS';
        document.getElementById('testBuyerCountry').value = 'FR';
        document.getElementById('testBuyerVat').value = 'FR40303265045';
        document.getElementById('testBuyerRef').value = 'FR-B2B-2026-09';
        document.getElementById('testLang').value = 'fr';
      } else if (preset === 'EU_INTRA_GOODS') {
        document.getElementById('testBuyerName').value = 'Dutch Logistics B.V.';
        document.getElementById('testBuyerCountry').value = 'NL';
        document.getElementById('testBuyerVat').value = 'NL123456789B01';
        document.getElementById('testBuyerRef').value = 'NL-IC-2026-44';
        document.getElementById('testLang').value = 'en';
      }
    }

    async function createTestInvoice() {
      const body = {
        scenario: document.getElementById('testScenario').value,
        language: document.getElementById('testLang').value,
        buyerName: document.getElementById('testBuyerName').value,
        buyerCountry: document.getElementById('testBuyerCountry').value,
        buyerVatId: document.getElementById('testBuyerVat').value,
        buyerReference: document.getElementById('testBuyerRef').value,
        itemName: document.getElementById('testItemName').value,
        unitPriceEur: Number(document.getElementById('testItemPrice').value),
        quantity: Number(document.getElementById('testItemQty').value),
      };
      const res = await fetch('/api/invoices/test?shop=' + encodeURIComponent(SHOP), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        showBannerText('error', 'Error: ' + (data.error || 'Failed to generate invoice'));
        return;
      }
      showBannerNodes('success', [
        'Issued validated EN 16931 invoice ',
        el('strong', '', data.invoice.invoiceNumber),
        ' (GoBD Hash: ',
        el('span', 'mono', String(data.invoice.recordHash || '').slice(0, 20) + '...'),
        ')',
      ]);
      showToast('Invoice ' + data.invoice.invoiceNumber + ' issued!');
      switchTab('invoices');
      await loadDashboard();
    }

    async function issueCreditNote(invoiceId) {
      const res = await fetch('/api/invoices/' + encodeURIComponent(invoiceId) + '/credit-note', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        showBannerText('error', data.error || 'Credit note failed');
        return;
      }
      showToast('Credit Note ' + data.invoice.invoiceNumber + ' (TypeCode 381) issued!');
      await loadDashboard();
    }

    async function verifyGobdChain() {
      const res = await fetch('/api/audit/verify?shop=' + encodeURIComponent(SHOP)).then(r => r.json());
      if (res.valid) {
        showBannerNodes('success', [
          el('strong', '', 'GoBD Audit Chain PASSED:'),
          ' ' + Number(res.totalRecords || 0) + ' finalized documents verified · 0 sequence gaps · 0 hash mismatches · Latest SHA-256: ',
          el('span', 'mono', res.latestHash),
        ]);
      } else {
        showBannerNodes('error', [
          el('strong', '', 'GoBD Audit Alert:'),
          ' Gaps=' + Number(res.sequenceGaps.length || 0) + ', Mismatches=' + Number(res.hashMismatches.length || 0),
        ]);
      }
    }

    async function runViesCheck() {
      const vatId = document.getElementById('viesInput').value;
      const res = await fetch('/api/vies/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vatId }),
      }).then(r => r.json());
      const pre = document.getElementById('viesResult');
      pre.classList.add('visible');
      pre.textContent = JSON.stringify(res, null, 2);
    }

    async function runXmlValidator() {
      const xml = document.getElementById('xmlToValidate').value;
      const res = await fetch('/api/validator/xml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xml }),
      }).then(r => r.json());
      const pre = document.getElementById('xmlValResult');
      pre.classList.add('visible');
      pre.textContent = JSON.stringify(res, null, 2);
    }

    function downloadDatevCsv() {
      const chart = encodeURIComponent(document.getElementById('datevChart').value);
      const from = encodeURIComponent(document.getElementById('datevFrom').value);
      const to = encodeURIComponent(document.getElementById('datevTo').value);
      window.open('/api/export/datev?shop=' + encodeURIComponent(SHOP) + '&chart=' + chart + '&from=' + from + '&to=' + to, '_blank', 'noopener');
    }

    async function saveShopSettings() {
      const s = JSON.parse(JSON.stringify(currentShopData.shop));
      s.seller.name = document.getElementById('setCompanyName').value;
      s.seller.vatId = document.getElementById('setVatId').value;
      s.seller.taxRegistrationId = document.getElementById('setTaxId').value;
      s.seller.legalRegistrationId = document.getElementById('setRegId').value;
      s.seller.address.line1 = document.getElementById('setStreet').value;
      s.seller.address.postalCode = document.getElementById('setZip').value;
      s.seller.address.city = document.getElementById('setCity').value;
      s.seller.address.countryCode = document.getElementById('setCountry').value.toUpperCase();
      s.seller.contact.name = document.getElementById('setContactName').value;
      s.seller.contact.phone = document.getElementById('setContactPhone').value;
      s.seller.contact.email = document.getElementById('setContactEmail').value;
      s.seller.electronicAddress = { schemeId: 'EM', value: s.seller.contact.email };
      s.iban = document.getElementById('setIban').value;
      s.bic = document.getElementById('setBic').value;
      s.invoicePrefix = document.getElementById('setInvPrefix').value;
      s.creditNotePrefix = document.getElementById('setCnPrefix').value;
      s.chartOfAccounts = document.getElementById('setChart').value;
      s.datevConsultantNumber = Number(document.getElementById('setBerater').value);
      s.datevClientNumber = Number(document.getElementById('setMandant').value);

      const res = await fetch('/api/shop?shop=' + encodeURIComponent(SHOP), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(s),
      });
      if (res.ok) {
        showToast('Company settings saved!');
        await loadDashboard();
      } else {
        showBannerText('error', 'Failed to save settings');
      }
    }

    async function upgradePlan(planTier) {
      const res = await fetch('/api/billing/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop: SHOP, plan: planTier }),
      }).then(r => r.json());
      if (res.confirmationUrl) {
        await fetch(res.confirmationUrl);
        showToast('Subscribed to ' + planTier + ' plan!');
        await loadDashboard();
      }
    }

    async function activatePlan(planTier) {
      await fetch('/api/billing/callback?shop=' + encodeURIComponent(SHOP) + '&plan=' + encodeURIComponent(planTier));
      showToast('Switched to ' + planTier);
      await loadDashboard();
    }

    document.getElementById('btnVerifyChain').addEventListener('click', verifyGobdChain);
    document.getElementById('btnOpenGenerator').addEventListener('click', () => switchTab('generator'));
    document.getElementById('btnRefreshDashboard').addEventListener('click', loadDashboard);
    document.getElementById('testScenario').addEventListener('change', applyScenarioPreset);
    document.getElementById('btnCreateTestInvoice').addEventListener('click', createTestInvoice);
    document.getElementById('btnRunVies').addEventListener('click', runViesCheck);
    document.getElementById('btnRunXmlValidator').addEventListener('click', runXmlValidator);
    document.getElementById('btnDownloadDatev').addEventListener('click', downloadDatevCsv);
    document.getElementById('btnSaveSettings').addEventListener('click', saveShopSettings);

    document.getElementById('dashboardTabs').addEventListener('click', (ev) => {
      const tabBtn = ev.target.closest('[data-tab]');
      if (tabBtn) switchTab(tabBtn.getAttribute('data-tab'));
    });

    document.getElementById('invoiceTableBody').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-credit-note-id]');
      if (btn) issueCreditNote(btn.getAttribute('data-credit-note-id'));
    });

    document.getElementById('planCards').addEventListener('click', (ev) => {
      const upBtn = ev.target.closest('[data-upgrade-plan]');
      if (upBtn) {
        upgradePlan(upBtn.getAttribute('data-upgrade-plan'));
        return;
      }
      const actBtn = ev.target.closest('[data-activate-plan]');
      if (actBtn) activatePlan(actBtn.getAttribute('data-activate-plan'));
    });

    document.getElementById('pdfLangPicker').addEventListener('change', loadDashboard);
    loadDashboard();
  </script>
</body>
</html>`;
}
