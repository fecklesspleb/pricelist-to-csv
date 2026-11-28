// migrate-app.js: WooCommerce <-> Shopify product CSV converter UI. Runs locally in the browser. MIT License.
import * as M from "./migrate.js";
import { decodeText } from "./sheet.js";
import { FREE_PRODUCT_LIMIT } from "./config.js";
import { t, warnText } from "./i18n.js";
import "./paid-link.js";

const $ = (id) => document.getElementById(id);
const S = { res: null, base: "" };
window.PricelistApp = { M, S };

function status(msg, kind = "") { const s = $("status"); s.textContent = msg; s.className = "status " + kind; }
const target = () => (S.res && S.res.format === "woo" ? "shopify" : "woo");
function o() {
  return { forceDraft: $("mstatus").value === "draft", weightUnit: $("wunit").value, vendor: $("mvendor").value.trim() };
}
const NAMES = { woo: "WooCommerce", shopify: "Shopify" };

function render() {
  const res = S.res; const tg = target(); const opt = o();
  $("wunitwrap").hidden = tg !== "woo"; $("mvendorwrap").hidden = tg !== "shopify";
  const recs = tg === "woo" ? M.wooFromModel(res.products, opt) : M.shopifyFromModel(res.products, opt);
  const headers = tg === "woo" ? M.wooMigrateHeaders(opt.weightUnit) : M.SHOPIFY_MIGRATE_HEADERS;
  const used = headers.filter(h => recs.some(r => r[h] !== "" && r[h] != null));
  const tbl = $("preview"); tbl.innerHTML = "";
  const thead = tbl.createTHead().insertRow();
  used.forEach(h => { const th = document.createElement("th"); th.textContent = h; thead.appendChild(th); });
  const tb = tbl.createTBody();
  recs.slice(0, 500).forEach(r => { const tr = tb.insertRow(); used.forEach(h => { tr.insertCell().textContent = String(r[h] ?? "").slice(0, 120); }); });
  const n = res.products.length;
  $("summary").textContent = t("mSummary", { products: n, rows: recs.length });
  const ul = $("mwarn"); ul.innerHTML = "";
  res.warnings.slice(0, 30).forEach(w => { const li = document.createElement("li"); li.textContent = warnText(w); ul.appendChild(li); });
  if (res.warnings.length > 30) { const li = document.createElement("li"); li.textContent = "… +" + (res.warnings.length - 30); ul.appendChild(li); }
  const over = FREE_PRODUCT_LIMIT > 0 && n > FREE_PRODUCT_LIMIT;
  $("dl").textContent = over ? t("dlFree", { limit: FREE_PRODUCT_LIMIT, total: n }) : t("dlAll", { n });
  const pn = $("paidnote"); if (pn) pn.hidden = !over;
}

function csvFor(limit) {
  const { products, limited } = M.limitModel(S.res.products, limit);
  return { csv: M.buildMigrationCSV(products, target(), o()), limited };
}
window.PricelistApp.csvFor = csvFor;

function download() {
  const { csv, limited } = csvFor(FREE_PRODUCT_LIMIT);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `${S.base || "products"}-to-${target()}${limited ? "-free" + FREE_PRODUCT_LIMIT : ""}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function onFile(file) {
  if (!file) return;
  S.base = file.name.replace(/\.(csv|txt)$/i, "");
  status(t("reading", { name: file.name }));
  try {
    const res = M.readProductCSV(decodeText(await file.arrayBuffer()), { catsAsTags: $("cattags").checked });
    S.res = res;
    if (!res.format) { status(t("mUnknown"), "err"); $("mapping").hidden = true; return; }
    if (!res.products.length) { status(t("mNone"), "err"); $("mapping").hidden = true; return; }
    status(t("mFound", { fmt: NAMES[res.format], products: res.products.length, variants: res.products.reduce((n, p) => n + p.variants.length, 0), target: NAMES[target()] }), "ok");
    $("mapping").hidden = false; render();
  } catch (e) { console.error(e); status(t("badSheet", { msg: e.message }), "err"); }
}

function boot() {
  $("file").addEventListener("change", (e) => { S.file = e.target.files[0]; onFile(S.file); });
  const drop = $("drop");
  ["dragover", "dragenter"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { S.file = e.dataTransfer.files[0]; onFile(S.file); });
  ["mstatus", "wunit", "mvendor"].forEach(id => $(id).addEventListener("input", () => S.res && S.res.format && render()));
  $("cattags").addEventListener("change", () => S.file && onFile(S.file));
  $("dl").addEventListener("click", download);
  document.querySelectorAll(".freelimit").forEach(el => { el.textContent = FREE_PRODUCT_LIMIT; });
}
if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", boot); else boot();
