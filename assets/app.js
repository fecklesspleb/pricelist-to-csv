// app.js: PDF price list converter UI. Everything runs locally in the browser. MIT License.
import * as pdfjs from "../vendor/pdfjs/pdf.min.js";
import * as core from "./core.js";
import { setupWorker } from "./pdfworker.js";
import { t } from "./i18n.js";
import { $, state, status, setTable, products, wireCommon, onReady } from "./mapper-ui.js";

setupWorker(pdfjs);
window.PricelistApp = { state, core, products }; // used by the automated tests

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
  await task.destroy(); // pdf.js 6.x: destroy() lives on the loading task, not the document
  return pages;
}
window.PricelistApp.readPdf = readPdf;

async function onFile(file) {
  if (!file) return;
  const name = file.name.replace(/\.pdf$/i, "");
  status(t("reading", { name: file.name }));
  try {
    const pages = await readPdf(await file.arrayBuffer());
    const chars = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + i.str.trim().length, 0), 0);
    if (chars < 20) { status(t("scanned"), "err"); $("mapping").hidden = true; return; }
    const tb = core.extractTable(pages);
    if (!tb.rows.length) { status(t("noRows"), "err"); $("mapping").hidden = true; return; }
    status(t("foundPdf", { rows: tb.rows.length, cols: tb.headers.length, pages: tb.meta.pages, merged: tb.meta.blocks > 1 ? t("merged", { n: tb.meta.blocks }) : "" }), "ok");
    setTable(tb, name);
  } catch (e) { console.error(e); status(t("couldNotRead", { msg: e.message }), "err"); }
}

onReady(() => wireCommon(onFile));
