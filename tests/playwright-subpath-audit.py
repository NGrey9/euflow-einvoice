#!/usr/bin/env python3
"""
Playwright Chromium Subpath Audit for EUFlow E-Invoice v1.1.1 (docs/).

Mounts docs/ at GitHub Pages subpath `/euflow-einvoice/` on 127.0.0.1 and verifies:
  1. Static security hygiene: Strict CSP `connect-src 'none'`, 0 CDNs, 0 raw HTML sinks,
     0 inline on*/style=, 0 pro-pack/ leakage, and exact 2/2 live Polar.sh checkout links.
  2. All 4 HTML pages (index.html, privacy.html, terms.html, support.html) render cleanly
     at Desktop (1440x900) and Mobile (390x844) with 0 console errors, 0 page errors,
     0 failed responses (>=400), 0 external requests, and 0px horizontal overflow.
  3. All enterprise XML presets (Valid 380, Broken Legacy ERP + Auto-Fix, Reverse Charge AE,
     UBL 2.1) and exact 2/2 live Polar.sh USD checkout links verify in the rendered DOM.
  4. Active XSS probe injected into #xml-input and rendered into the printable HTML Audit
     Report triggers 0 script execution (`window.__xss === undefined`, 0 dialogs).
"""

from __future__ import annotations

import http.server
import json
import os
import re
import socketserver
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = ROOT / "docs"
SUBPATH = "/euflow-einvoice"

EXPECTED_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    "font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none';"
)

EXPECTED_POLAR_LINKS = {
    "https://buy.polar.sh/polar_cl_Ecg7jBMaMuCuO8c88FbUi8gv3fRfF7Ih168TK2LUhVG",
    "https://buy.polar.sh/polar_cl_hSkScguYzT1T7E9G771Du2MqtoK9DiWVBnffI1geyzY",
}

VIEWPORTS = [
    ("desktop-1440x900", {"width": 1440, "height": 900}),
    ("mobile-390x844", {"width": 390, "height": 844}),
]

PAGES = ["index.html", "privacy.html", "terms.html", "support.html"]


def _launch_browser(p):
    candidates = [
        {"headless": True},
        {"headless": True, "channel": "chrome"},
        {"headless": True, "channel": "msedge"},
    ]
    ms_pw = Path(os.environ.get("LOCALAPPDATA", "")) / "ms-playwright"
    if ms_pw.is_dir():
        for exe in sorted(ms_pw.glob("chromium-*/chrome-win*/chrome.exe"), reverse=True):
            candidates.append({"headless": True, "executable_path": str(exe)})
    for kwargs in candidates:
        try:
            return p.chromium.launch(**kwargs)
        except Exception:
            continue
    raise RuntimeError("No Chromium/Chrome/Edge executable available for Playwright")


class SubpathHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean == SUBPATH or clean == SUBPATH + "/":
            rel = "index.html"
        elif clean.startswith(SUBPATH + "/"):
            rel = clean[len(SUBPATH) + 1 :]
        else:
            return str(DOCS_DIR / "__subpath_violation_404__")
        return str((DOCS_DIR / rel).resolve())

    def log_message(self, format: str, *args) -> None:
        return


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def start_local_server():
    server = ReusableTCPServer(("127.0.0.1", 0), SubpathHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def run_static_security_audit() -> None:
    assert not (ROOT / "pro-pack").exists(), "Commercial pro-pack/ directory must not exist in public MIT repo"
    zip_leaks = [
        p for p in ROOT.rglob("*.zip")
        if not any(part in {".git", "node_modules", "dist"} for part in p.parts)
    ]
    assert len(zip_leaks) == 0, f"Unexpected ZIP archive leaked into public MIT repo: {zip_leaks}"

    forbidden_html_patterns = [
        (re.compile(r"\bon[a-z]+\s*=", re.IGNORECASE), "inline on* handler"),
        (re.compile(r"\bstyle\s*=", re.IGNORECASE), "inline style="),
        (re.compile(r"https?://(?:cdn\.|unpkg\.|cdnjs\.|fonts\.googleapis|fonts\.gstatic)", re.IGNORECASE), "external CDN"),
    ]
    for page_name in PAGES:
        text = (DOCS_DIR / page_name).read_text(encoding="utf-8")
        assert EXPECTED_CSP in text, f"Missing exact Strict CSP in docs/{page_name}"
        for pat, label in forbidden_html_patterns:
            assert not pat.search(text), f"Forbidden {label} found in docs/{page_name}"

    app_js = (DOCS_DIR / "app.js").read_text(encoding="utf-8")
    for sink in [
        re.compile(r"\binn" + r"erHTML\b"),
        re.compile(r"\bout" + r"erHTML\b"),
        re.compile(r"\binsertAdj" + r"acentHTML\b"),
        re.compile(r"\bdocument\.wr" + r"ite\b"),
        re.compile(r"\bev" + r"al\s*\("),
        re.compile(r"\bnew\s+Fun" + r"ction\b"),
    ]:
        assert not sink.search(app_js), f"Forbidden DOM/code sink {sink.pattern} in docs/app.js"

    index_html = (DOCS_DIR / "index.html").read_text(encoding="utf-8")
    found_polar = set(re.findall(r"https://buy\.polar\.sh/[A-Za-z0-9_-]+", index_html))
    assert found_polar == EXPECTED_POLAR_LINKS, f"Expected exact 2 Polar.sh links, got {found_polar}"


def run_audit() -> dict:
    run_static_security_audit()
    server, port = start_local_server()
    base_url = f"http://127.0.0.1:{port}{SUBPATH}"
    summary: dict = {
        "subpathBaseUrl": base_url,
        "pagesChecked": [],
        "polarLinksVerified": 0,
        "presetsVerified": False,
        "xssProbePassed": False,
    }

    try:
        with sync_playwright() as p:
            browser = _launch_browser(p)
            try:
                for page_name in PAGES:
                    for vp_name, vp_size in VIEWPORTS:
                        context = browser.new_context(viewport=vp_size)
                        page = context.new_page()
                        console_errors: list[str] = []
                        page_errors: list[str] = []
                        failed_requests: list[str] = []
                        external_requests: list[str] = []
                        dialogs: list[str] = []

                        page.on(
                            "console",
                            lambda msg: console_errors.append(f"{msg.type}: {msg.text}")
                            if msg.type == "error"
                            else None,
                        )
                        page.on("pageerror", lambda err: page_errors.append(str(err)))
                        page.on("dialog", lambda dlg: (dialogs.append(dlg.message), dlg.dismiss()))
                        page.on(
                            "request",
                            lambda req: external_requests.append(req.url)
                            if not (
                                req.url.startswith(f"http://127.0.0.1:{port}/")
                                or req.url.startswith("data:")
                                or req.url.startswith("blob:")
                            )
                            else None,
                        )
                        page.on(
                            "response",
                            lambda resp: failed_requests.append(f"{resp.status} {resp.url}")
                            if resp.status >= 400
                            else None,
                        )

                        page.goto(f"{base_url}/{page_name}", wait_until="networkidle")
                        metrics = page.evaluate(
                            """() => {
                              const docEl = document.documentElement;
                              const body = document.body;
                              const h1 = document.querySelector('h1');
                              return {
                                innerWidth: window.innerWidth,
                                docScrollWidth: docEl.scrollWidth,
                                bodyScrollWidth: body.scrollWidth,
                                overflowPx: Math.max(docEl.scrollWidth, body.scrollWidth) - window.innerWidth,
                                h1Visible: Boolean(h1 && h1.getBoundingClientRect().height > 0),
                                xssType: typeof window.__xss,
                              };
                            }"""
                        )

                        assert len(console_errors) == 0, f"Console errors on {page_name} ({vp_name}): {console_errors}"
                        assert len(page_errors) == 0, f"Page errors on {page_name} ({vp_name}): {page_errors}"
                        assert len(failed_requests) == 0, f"Failed requests on {page_name} ({vp_name}): {failed_requests}"
                        assert len(external_requests) == 0, f"External requests on {page_name} ({vp_name}): {external_requests}"
                        assert len(dialogs) == 0, f"Unexpected dialogs on {page_name} ({vp_name}): {dialogs}"
                        assert metrics["overflowPx"] <= 0, (
                            f"Horizontal overflow {metrics['overflowPx']}px on {page_name} ({vp_name})"
                        )
                        assert metrics["h1Visible"], f"Missing visible <h1> on {page_name} ({vp_name})"
                        assert metrics["xssType"] == "undefined"

                        if page_name == "index.html" and vp_name == "desktop-1440x900":
                            polar_hrefs = set(
                                page.evaluate(
                                    """() => Array.from(document.querySelectorAll('a[href^="https://buy.polar.sh/"]'))
                                      .map((a) => a.getAttribute('href'))"""
                                )
                            )
                            assert polar_hrefs == EXPECTED_POLAR_LINKS, (
                                f"DOM Polar.sh link mismatch: got {polar_hrefs}"
                            )
                            summary["polarLinksVerified"] = len(polar_hrefs)

                            # Test Broken Legacy ERP -> Auto-Fix -> 100/100 PASS + UBL 2.1
                            page.click("#btn-sample-broken-erp")
                            verdict_fail = page.locator("#inspector-verdict").inner_text()
                            assert "FAIL" in verdict_fail, f"Expected FAIL on Broken Legacy ERP, got {verdict_fail}"

                            page.click("#btn-apply-autofix")
                            verdict_fixed = page.locator("#inspector-verdict").inner_text()
                            assert "PASS" in verdict_fixed and "100/100" in verdict_fixed, (
                                f"Expected PASS 100/100 after Auto-Fix, got {verdict_fixed}"
                            )

                            page.click("#btn-sample-ubl")
                            syntax_badge = page.locator("#xml-syntax-badge").inner_text()
                            assert "UBL" in syntax_badge, f"Expected UBL badge, got {syntax_badge}"
                            summary["presetsVerified"] = True

                            # Active XSS probe inside XML input + Printable HTML report
                            page.click("#btn-sample-380")
                            xss_result = page.evaluate(
                                """() => {
                                  const raw = document.getElementById('xml-input').value;
                                  const poisoned = raw.replace(
                                    'RE-2026-000042',
                                    'RE-&lt;img src=x onerror=window.__xss=1&gt;&lt;script&gt;window.__xss=2&lt;/script&gt;'
                                  );
                                  document.getElementById('xml-input').value = poisoned;
                                  document.getElementById('btn-validate-xml').click();
                                  const report = window.EUFlowInspector.inspectInvoiceXml(poisoned);
                                  return {
                                    xssType: typeof window.__xss,
                                    printableHtml: window.EUFlowInspector.buildAuditReportHtml(report, '2026-12-26T00:00:00.000Z'),
                                  };
                                }"""
                            )
                            assert xss_result["xssType"] == "undefined", "XSS executed on EUFlow workbench!"

                            report_page = context.new_page()
                            report_errors: list[str] = []
                            report_dialogs: list[str] = []
                            report_page.on("pageerror", lambda err: report_errors.append(str(err)))
                            report_page.on("dialog", lambda dlg: (report_dialogs.append(dlg.message), dlg.dismiss()))
                            report_page.set_content(xss_result["printableHtml"], wait_until="load")
                            report_xss = report_page.evaluate("() => typeof window.__xss")
                            assert report_xss == "undefined", "XSS executed inside printable HTML Audit Report!"
                            assert len(report_errors) == 0, f"Printable HTML page errors: {report_errors}"
                            assert len(report_dialogs) == 0, f"Printable HTML dialogs: {report_dialogs}"
                            report_page.close()

                            assert len(dialogs) == 0, f"Dialogs triggered during XSS probe: {dialogs}"
                            assert len(console_errors) == 0, f"Console errors after XSS probe: {console_errors}"
                            assert len(page_errors) == 0, f"Page errors after XSS probe: {page_errors}"
                            summary["xssProbePassed"] = True

                        summary["pagesChecked"].append(
                            {
                                "page": page_name,
                                "viewport": vp_name,
                                "overflowPx": metrics["overflowPx"],
                                "consoleErrors": len(console_errors),
                                "pageErrors": len(page_errors),
                                "failedRequests": len(failed_requests),
                                "externalRequests": len(external_requests),
                            }
                        )
                        context.close()
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()

    return summary


if __name__ == "__main__":
    result = run_audit()
    print(json.dumps({"status": "PASS", **result}, indent=2))
