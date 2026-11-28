// mapper-ui.js: shared column-mapping, preview and download UI for the PDF and spreadsheet converters. MIT License.
import * as core from "./core.js";
import { FREE_PRODUCT_LIMIT } from "./config.js";
import { t, fieldLabel, warnText } from "./i18n.js";
import "./paid-link.js";

export const $ = (id) => document.getElementById(id);
export const state = { table: null, map: [], fileName: "" };

export function status(msg, kind = "") { const s = $("status"); s.textContent = msg; s.className = "status " + kind; }

export function setTable(table, fileName) {
  state.table = table; state.fileName = fileName;
  state.map = core.guessMapping(table.headers, table.rows, table.meta.moneyCols);
  $("numfmt").value = table.meta.numFmt;
  renderMapping(); renderPreview();
  $("mapping").hidden = false;
}

export function renderMapping() {
  const box = $("map-cols"); box.innerHTML = "";
  state.table.headers.forEach((h, i) => {
    const sample = state.table.rows.slice(0, 3).map(r => r.cells[i]).filter(Boolean).join(" · ");
    const wrap = document.createElement("label"); wrap.className = "mapcol";
    const title = document.createElement("span"); title.className = "colname"; title.textContent = h || t("column", { n: i + 1 });
    const sm = document.createElement("small"); sm.textContent = sample.slice(0, 80);
    const sel = document.createElement("select"); sel.dataset.col = i;
    for (const [v] of core.FIELDS) { const o = document.createElement("option"); o.value = v; o.textContent = fieldLabel(v); sel.appendChild(o); }
    sel.value = state.map[i];
    sel.addEventListener("change", () => { state.map[i] = sel.value; renderPreview(); });
    wrap.append(title, sel, sm); box.appendChild(wrap);
  });
}

export function opts() {
  return {
    numFmt: $("numfmt").value, vendor: $("vendor").value.trim(), optionName: $("optname").value.trim() || "Size",
    markup: parseFloat($("markup").value) || 0, round99: $("round99").checked, useSections: $("sections").checked,
    status: $("pstatus").value,
  };
}

export function products() { return core.buildProducts(state.table.rows, state.map, opts()); }

export function renderPreview() {
  const P = products(); const plat = $("platform").value;
  const recs = plat === "woo" ? core.wooRecords(P) : core.shopifyRecords(P, plat === "shopify-legacy");
  const headers = plat === "woo" ? core.WOO_HEADERS : plat === "shopify-legacy" ? core.SHOPIFY_LEGACY_HEADERS : core.SHOPIFY_HEADERS;
  const used = headers.filter(h => recs.some(r => r[h] !== "" && r[h] != null));
  const tbl = $("preview"); tbl.innerHTML = "";
  const thead = tbl.createTHead().insertRow();
  used.forEach(h => { const th = document.createElement("th"); th.textContent = h; thead.appendChild(th); });
  const tb = tbl.createTBody();
  recs.slice(0, 500).forEach(r => { const tr = tb.insertRow(); used.forEach(h => { tr.insertCell().textContent = r[h] ?? ""; }); });
  const nprod = P.groups.length, nvar = P.groups.reduce((n, g) => n + g.variants.length, 0);
  const wc = P.warnCodes || [];
  $("summary").textContent = t("summary", { products: nprod, variants: nvar }) +
    (wc.length ? t("warnings", { n: wc.length, list: wc.slice(0, 5).map(w => warnText(w)).join("; ") + (wc.length > 5 ? "…" : "") }) : "");
  const over = FREE_PRODUCT_LIMIT > 0 && nprod > FREE_PRODUCT_LIMIT;
  $("dl").textContent = over ? t("dlFree", { limit: FREE_PRODUCT_LIMIT, total: nprod }) : t("dlAll", { n: nprod });
  const pn = $("paidnote"); if (pn) pn.hidden = !over;
}

export function downloadBlob(text, name) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function download() {
  const P = core.limitProducts(products(), FREE_PRODUCT_LIMIT);
  const plat = $("platform").value;
  downloadBlob(core.buildCSV(P, plat), `${state.fileName || "pricelist"}-${plat}${P.limited ? "-free" + FREE_PRODUCT_LIMIT : ""}.csv`);
}

export function wireCommon(onFile) {
  $("file").addEventListener("change", (e) => onFile(e.target.files[0]));
  const drop = $("drop");
  ["dragover", "dragenter"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => onFile(e.dataTransfer.files[0]));
  ["platform", "numfmt", "vendor", "optname", "markup", "round99", "sections", "pstatus"].forEach(id => $(id).addEventListener("input", () => state.table && renderPreview()));
  $("dl").addEventListener("click", download);
  document.querySelectorAll(".freelimit").forEach(el => { el.textContent = FREE_PRODUCT_LIMIT; });
}

export function onReady(fn) { if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", fn); else fn(); }
