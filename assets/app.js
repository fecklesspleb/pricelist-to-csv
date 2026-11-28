// app.js: converter UI. Everything runs locally in the browser. MIT License.
import * as pdfjs from "../vendor/pdfjs/pdf.min.js";
import * as core from "./core.js";
import { GUMROAD_URL, FREE_PRODUCT_LIMIT } from "./config.js";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;

const $ = (id) => document.getElementById(id);
const state = { table: null, map: [], fileName: "" };
window.PricelistApp = { state, core }; // used by the automated tests

export async function readPdf(buf) {
  const task = pdfjs.getDocument({ data: buf, isEvalSupported: false, disableFontFace: true, useSystemFonts: true, stopAtErrors: false });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const items = tc.items.filter(it => it.str !== undefined && Math.abs(it.transform[1]) < 0.01 && Math.abs(it.transform[2]) < 0.01)
      .map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 10 }));
    pages.push({ items });
  }
  await task.destroy();
  return pages;
}
window.PricelistApp.readPdf = readPdf;

function status(msg, kind = "") { const s = $("status"); s.textContent = msg; s.className = "status " + kind; }

async function onFile(file) {
  if (!file) return;
  state.fileName = file.name.replace(/\.pdf$/i, "");
  status("Reading " + file.name + " locally...");
  try {
    const pages = await readPdf(await file.arrayBuffer());
    const chars = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + i.str.trim().length, 0), 0);
    if (chars < 20) { status("No selectable text found. This looks like a scanned or image-only PDF, which this tool does not support.", "err"); $("mapping").hidden = true; return; }
    const t = core.extractTable(pages);
    state.table = t;
    if (!t.rows.length) { status("Text found, but no table rows were detected. See the limits section below.", "err"); return; }
    state.map = core.guessMapping(t.headers, t.rows, t.meta.moneyCols);
    $("numfmt").value = t.meta.numFmt;
    status(`Found ${t.rows.length} rows in ${t.headers.length} columns across ${t.meta.pages} page(s)` + (t.meta.blocks > 1 ? ` (${t.meta.blocks} side-by-side tables merged)` : "") + ". Check the column mapping below.", "ok");
    renderMapping(); renderPreview();
    $("mapping").hidden = false;
  } catch (e) { console.error(e); status("Could not read this PDF: " + e.message, "err"); }
}

function renderMapping() {
  const box = $("map-cols"); box.innerHTML = "";
  state.table.headers.forEach((h, i) => {
    const sample = state.table.rows.slice(0, 3).map(r => r.cells[i]).filter(Boolean).join(" · ");
    const wrap = document.createElement("label"); wrap.className = "mapcol";
    const title = document.createElement("span"); title.className = "colname"; title.textContent = h || "Column " + (i + 1);
    const sm = document.createElement("small"); sm.textContent = sample.slice(0, 80);
    const sel = document.createElement("select"); sel.dataset.col = i;
    for (const [v, lab] of core.FIELDS) { const o = document.createElement("option"); o.value = v; o.textContent = lab; sel.appendChild(o); }
    sel.value = state.map[i];
    sel.addEventListener("change", () => { state.map[i] = sel.value; renderPreview(); });
    wrap.append(title, sel, sm); box.appendChild(wrap);
  });
}

function opts() {
  return {
    numFmt: $("numfmt").value, vendor: $("vendor").value.trim(), optionName: $("optname").value.trim() || "Size",
    markup: parseFloat($("markup").value) || 0, round99: $("round99").checked, useSections: $("sections").checked,
    status: $("pstatus").value,
  };
}

function products() { return core.buildProducts(state.table.rows, state.map, opts()); }
window.PricelistApp.products = products;

function renderPreview() {
  const P = products();
  const recs = $("platform").value === "woo" ? core.wooRecords(P) : core.shopifyRecords(P, $("platform").value === "shopify-legacy");
  const headers = $("platform").value === "woo" ? core.WOO_HEADERS : $("platform").value === "shopify-legacy" ? core.SHOPIFY_LEGACY_HEADERS : core.SHOPIFY_HEADERS;
  const used = headers.filter(h => recs.some(r => r[h] !== "" && r[h] != null));
  const tbl = $("preview"); tbl.innerHTML = "";
  const thead = tbl.createTHead().insertRow();
  used.forEach(h => { const th = document.createElement("th"); th.textContent = h; thead.appendChild(th); });
  const tb = tbl.createTBody();
  recs.forEach(r => { const tr = tb.insertRow(); used.forEach(h => { tr.insertCell().textContent = r[h] ?? ""; }); });
  $("summary").textContent = `${P.groups.length} products, ${P.groups.reduce((n, g) => n + g.variants.length, 0)} variants. Preview shows non-empty columns only; the CSV contains every header.` + (P.warnings.length ? ` ${P.warnings.length} warning(s): ` + P.warnings.slice(0, 5).join("; ") + (P.warnings.length > 5 ? "..." : "") : "");
  const over = P.groups.length > FREE_PRODUCT_LIMIT;
  $("dl").textContent = over ? `Download CSV (free: first ${FREE_PRODUCT_LIMIT} of ${P.groups.length} products)` : `Download CSV (${P.groups.length} products)`;
  $("paidnote").hidden = !over;
}

function download() {
  const P = core.limitProducts(products(), FREE_PRODUCT_LIMIT);
  const csv = core.buildCSV(P, $("platform").value);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${state.fileName || "pricelist"}-${$("platform").value}${P.limited ? "-free" + FREE_PRODUCT_LIMIT : ""}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

window.addEventListener("DOMContentLoaded", () => {
  $("file").addEventListener("change", (e) => onFile(e.target.files[0]));
  const drop = $("drop");
  ["dragover", "dragenter"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => onFile(e.dataTransfer.files[0]));
  ["platform", "numfmt", "vendor", "optname", "markup", "round99", "sections", "pstatus"].forEach(id => $(id).addEventListener("input", () => state.table && renderPreview()));
  $("dl").addEventListener("click", download);
  const live = !!(GUMROAD_URL && /^https?:\/\//i.test(GUMROAD_URL) && !/TODO/i.test(GUMROAD_URL));
  document.querySelectorAll("a.paid").forEach(a => {
    if (live) { a.href = GUMROAD_URL; a.referrerPolicy = "origin"; a.hidden = false; if (a.dataset.liveLabel) a.textContent = a.dataset.liveLabel; }
    else { a.removeAttribute("href"); a.hidden = true; }
  });
  $("freelimit").textContent = FREE_PRODUCT_LIMIT;
});
