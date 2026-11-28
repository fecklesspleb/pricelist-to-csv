// sheet-app.js: Excel (.xlsx) / CSV price list converter UI. Runs locally in the browser. MIT License.
import * as core from "./core.js";
import * as sheet from "./sheet.js";
import { t } from "./i18n.js";
import { $, state, status, setTable, products, wireCommon, onReady } from "./mapper-ui.js";

const S = { sheets: [] };
window.PricelistApp = { state, core, sheet, products, S };

function showSheet(i) {
  const s = S.sheets[i];
  if (!s.table.rows.length) { status(t("sheetNoRows"), "err"); $("mapping").hidden = true; return; }
  const hdr = s.table.meta.headerFound ? t("hdrRow", { n: s.table.meta.headerRow }) : t("noHdr");
  status(t("foundSheet", { rows: s.table.rows.length, cols: s.table.headers.length, sheet: s.name, hdr }), "ok");
  setTable(s.table, S.base);
}

async function onFile(file) {
  if (!file) return;
  S.base = file.name.replace(/\.(xlsx|xlsm|csv|tsv|txt)$/i, "");
  status(t("reading", { name: file.name }));
  try {
    const res = await sheet.readSpreadsheet(await file.arrayBuffer(), file.name);
    S.sheets = res.sheets;
    const sel = $("sheetsel"); sel.innerHTML = "";
    S.sheets.forEach((s, i) => { const o = document.createElement("option"); o.value = i; o.textContent = s.name; sel.appendChild(o); });
    $("sheetwrap").hidden = S.sheets.length < 2;
    // Default to the sheet that looks most like a product table (most filled cells, 2+ columns).
    const score = (s) => s.table.rows.length * (s.table.headers.length >= 2 ? s.table.headers.length : 0.1);
    let first = 0; S.sheets.forEach((s, i) => { if (score(s) > score(S.sheets[first])) first = i; });
    sel.value = first;
    if (!S.sheets.length) { status(t("sheetNoRows"), "err"); return; }
    showSheet(first);
  } catch (e) {
    if (e.message !== "old-xls") console.warn(e);
    $("mapping").hidden = true;
    status(e.message === "old-xls" ? t("oldXls") : t("badSheet", { msg: e.message }), "err");
  }
}

onReady(() => {
  wireCommon(onFile);
  $("sheetsel").addEventListener("change", (e) => showSheet(Number(e.target.value)));
});
