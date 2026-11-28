// core.js: pure functions (no DOM, no network). MIT License.
// Turns positioned text items (from pdf.js getTextContent) into table rows,
// then maps rows to Shopify / WooCommerce product CSV.

// ---------- Official header sets (see NOTES.md for sources) ----------
// Shopify current product CSV template (help.shopify.com/csv/product_template.csv),
// core subset in template order. Google Shopping, metafield, unit-price and
// packed-dimension columns are omitted (optional; omitted columns are left unchanged).
export const SHOPIFY_HEADERS = [
  "Title", "URL handle", "Description", "Vendor", "Product category", "Type", "Tags",
  "Published on online store", "Status", "SKU", "Variant Barcodes",
  "Option1 name", "Option1 value", "Price", "Compare-at price", "Cost per item",
  "Charge tax", "Inventory tracker", "Inventory quantity",
  "Continue selling when out of stock", "Requires shipping", "Fulfillment service", "Gift card",
];
// Shopify legacy template (pre-2024 names, still accepted per Shopify docs).
export const SHOPIFY_LEGACY_HEADERS = [
  "Handle", "Title", "Body (HTML)", "Vendor", "Product Category", "Type", "Tags", "Published",
  "Option1 Name", "Option1 Value", "Variant SKU", "Variant Inventory Tracker",
  "Variant Inventory Qty", "Variant Inventory Policy", "Variant Fulfillment Service",
  "Variant Price", "Variant Compare At Price", "Variant Requires Shipping", "Variant Taxable",
  "Variant Barcode", "Gift Card", "Cost per item", "Status",
];
// WooCommerce built-in product CSV importer schema (core subset).
export const WOO_HEADERS = [
  "Type", "SKU", "GTIN, UPC, EAN, or ISBN", "Name", "Published", "Visibility in catalog",
  "Short description", "Description", "Tax status", "In stock?", "Stock",
  "Sale price", "Regular price", "Categories", "Tags", "Parent",
  "Attribute 1 name", "Attribute 1 value(s)", "Attribute 1 visible", "Attribute 1 global",
];

export const FIELDS = [
  ["ignore", "(ignore)"], ["sku", "SKU"], ["title", "Title / product name"],
  ["description", "Description"], ["price", "Price (sell)"], ["cost", "Cost (wholesale)"],
  ["compare", "Compare-at / MSRP"], ["vendor", "Vendor / brand"], ["barcode", "Barcode (UPC/EAN)"],
  ["type", "Type / category"], ["tags", "Tags"], ["option", "Variant option (size, color...)"],
  ["qty", "Inventory quantity"],
];

// ---------- Text geometry ----------
// items: [{str, x, y, w, h}] in PDF user space (y grows upward).
export function splitWideItems(items) {
  const out = [];
  for (const it of items) {
    const s = it.str;
    if (!s || !s.trim()) continue;
    if (!/\S\s{3,}\S/.test(s) || !it.w) { out.push({ ...it, str: s.trim() }); continue; }
    const cw = it.w / s.length; // proportional estimate
    const re = /\S+(?:\s{1,2}\S+)*/g; let m;
    while ((m = re.exec(s))) out.push({ str: m[0], x: it.x + m.index * cw, y: it.y, w: m[0].length * cw, h: it.h });
  }
  return out;
}

export function groupLines(items) {
  const its = splitWideItems(items).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    const fs = it.h || 10;
    let line = lines.length ? lines[lines.length - 1] : null;
    if (!line || Math.abs(line.y - it.y) > fs * 0.45) { line = { y: it.y, fs, items: [] }; lines.push(line); }
    line.items.push(it);
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.frags = mergeFrags(l.items, l.fs);
  }
  return lines;
}

// Join items that are clearly the same phrase (small gap) into fragments.
function mergeFrags(items, fs) {
  const frags = [];
  for (const it of items) {
    const f = frags[frags.length - 1];
    const gap = f ? it.x - (f.x + f.w) : Infinity;
    if (f && gap < fs * 0.6) {
      f.str += (gap > fs * 0.12 ? " " : "") + it.str;
      f.w = Math.max(f.w, it.x + it.w - f.x);
    } else frags.push({ str: it.str, x: it.x, w: it.w });
  }
  return frags;
}

// ---------- Header detection ----------
const HEADER_WORDS = /\b(sku|item|code|part|art|model|ref|style|upc|ean|gtin|barcode|isbn|desc|description|product|name|title|price|cost|msrp|srp|rrp|retail|wholesale|dealer|net|unit|qty|quantity|stock|size|color|colour|brand|vendor|manufacturer|category|pack|uom|weight|case|list|map|each|ea)\b|#/i;
// Spanish / German / Portuguese header stems (no trailing \b: JS \b is ASCII-only).
const HEADER_WORDS_INTL = /\b(precio|pre\u00e7o|preco|preis|coste|costo|custo|referencia|refer\u00eancia|c\u00f3digo|codigo|artikel|bezeichnung|beschreibung|descripci|descri\u00e7|nombre|nome|produto|producto|marca|marke|hersteller|fabricante|cantidad|quantidade|menge|existencias|estoque|lager|talla|tamanho|gr\u00f6\u00dfe|farbe|categor|kategorie|pvp|uvp|einkaufspreis|verkaufspreis|neto|netto|unidad|einheit)/i;
function isHeaderWord(s) { return HEADER_WORDS.test(s) || HEADER_WORDS_INTL.test(s); }

function normLabel(s) { return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9#\u00df]+/g, " ").trim(); }
export { isHeaderWord, normLabel };

export function findHeader(pages) {
  let best = null;
  pages.forEach((p, pi) => p.lines.slice(0, 40).forEach((l, li) => {
    if (l.frags.length < 2) return;
    const hits = l.frags.filter(f => isHeaderWord(f.str) && !/\d{3,}/.test(f.str)).length;
    if (hits < 2 || hits / l.frags.length < 0.6) return;
    const score = hits - (l.frags.length - hits) * 0.5;
    if (!best || score > best.score) best = { pi, li, score, line: l };
  }));
  if (!best) return null;
  return { pageIndex: best.pi, lineIndex: best.li, cells: best.line.frags.map(f => ({ ...f })), labels: best.line.frags.map(f => f.str) };
}

// Detect side-by-side repeated tables: labels like [A,B,C,A,B,C].
export function splitBlocks(cells) {
  const n = cells.length; const L = cells.map(c => normLabel(c.str));
  for (let k = 2; k <= n / 2; k++) {
    if (n % k) continue;
    let ok = true;
    for (let i = k; i < n; i++) if (L[i] !== L[i % k]) { ok = false; break; }
    if (ok) { const blocks = []; for (let i = 0; i < n; i += k) blocks.push(cells.slice(i, i + k)); return blocks; }
  }
  return [cells];
}

// Coverage profile of fragments across x (1pt bins).
function coverage(lines, x0, x1) {
  const W = Math.max(1, Math.ceil(x1 - x0)); const cov = new Float32Array(W + 1);
  for (const l of lines) for (const f of l.frags) {
    const a = Math.max(0, Math.floor(f.x - x0)), b = Math.min(W, Math.ceil(f.x + f.w - x0));
    for (let i = a; i < b; i++) cov[i]++;
  }
  return cov;
}

// Column boundaries between adjacent header cells = least-covered x between their centers.
export function bandsFromHeader(cells, dataLines, xmin, xmax) {
  const cov = coverage(dataLines, xmin, xmax);
  const bounds = [];
  for (let i = 0; i < cells.length - 1; i++) {
    const a = cells[i], b = cells[i + 1];
    const lo = Math.max(a.x + a.w * 0.5, a.x + 2), hi = Math.min(b.x + b.w * 0.5, b.x + b.w - 2);
    let bestX = (a.x + a.w + b.x) / 2, bestV = Infinity, runStart = -1, bestRun = 0;
    // pick middle of the longest minimum-coverage run
    let minV = Infinity;
    for (let x = Math.floor(lo); x <= Math.ceil(hi); x++) minV = Math.min(minV, cov[Math.max(0, Math.min(cov.length - 1, x - xmin))]);
    for (let x = Math.floor(lo); x <= Math.ceil(hi) + 1; x++) {
      const v = x <= Math.ceil(hi) ? cov[Math.max(0, Math.min(cov.length - 1, x - xmin))] : Infinity;
      if (v === minV) { if (runStart < 0) runStart = x; }
      else if (runStart >= 0) { const len = x - runStart; if (len > bestRun) { bestRun = len; bestX = runStart + len / 2; bestV = minV; } runStart = -1; }
    }
    bounds.push(bestX);
  }
  return bounds;
}

// Fallback when no header line: columns = x intervals covered by fragments of multi-cell lines.
export function bandsFromData(dataLines, xmin, xmax) {
  const multi = dataLines.filter(l => l.frags.length >= 2);
  if (!multi.length) return { bounds: [], ncols: 1 };
  const cov = coverage(multi, xmin, xmax);
  const thr = Math.max(1, multi.length * 0.08);
  const bounds = []; let inGap = false, gs = 0, started = false;
  for (let i = 0; i < cov.length; i++) {
    if (cov[i] < thr) { if (!inGap) { inGap = true; gs = i; } }
    else { if (inGap && started && i - gs >= 4) bounds.push(xmin + (gs + i) / 2); inGap = false; started = true; }
  }
  return { bounds, ncols: bounds.length + 1 };
}

function assign(frags, bounds, xLo, xHi) {
  const cells = new Array(bounds.length + 1).fill("");
  const edges = [xLo, ...bounds, xHi];
  for (const f of frags) {
    let best = 0, bestOv = -Infinity;
    for (let c = 0; c < edges.length - 1; c++) {
      const ov = Math.min(f.x + f.w, edges[c + 1]) - Math.max(f.x, edges[c]);
      if (ov > bestOv) { bestOv = ov; best = c; }
    }
    cells[best] = cells[best] ? cells[best] + " " + f.str : f.str;
  }
  return cells;
}

// ---------- Money ----------
const CUR_SRC = "(US\\$|C\\$|A\\$|NZ\\$|USD|EUR|GBP|CAD|AUD|NZD|CHF|SEK|NOK|DKK|JPY|MXN|INR|ZAR|R\\$|kr|zł|[$€£¥₹])";
const CUR = new RegExp(CUR_SRC, "gi");      // for replace()
const CUR1 = new RegExp(CUR_SRC, "i");      // for test()
export function looksMoney(s) {
  if (!s) return false; const t = s.trim();
  if (!/\d/.test(t) || /[a-z]{4,}/i.test(t.replace(CUR, ""))) return false;
  const core = t.replace(CUR, "").replace(/[\s\u00a0']/g, "");
  if (!/^-?\d[\d.,]*$/.test(core)) return false;
  return CUR1.test(t) || /[.,]\d{2}$/.test(core);
}
export function detectNumberFormat(values) {
  let eu = 0, us = 0;
  for (const v of values) {
    const c = (v || "").replace(CUR, "").replace(/[\s\u00a0']/g, "");
    if (/,\d{1,2}$/.test(c) || /\.\d{3},/.test(c)) eu++;
    else if (/\.\d{1,2}$/.test(c) || /,\d{3}\./.test(c)) us++;
  }
  return eu > us ? "eu" : "us";
}
export function parseMoney(s, fmt = "us") {
  if (s == null) return null;
  let c = String(s).replace(CUR, "").replace(/[\s\u00a0']/g, "");
  if (!c || !/^-?\d[\d.,]*$/.test(c)) return null;
  if (fmt === "eu") c = c.replace(/\./g, "").replace(",", ".");
  else c = c.replace(/,/g, "");
  const v = Number(c);
  return Number.isFinite(v) ? v : null;
}
export function fmtMoney(v) { return v == null ? "" : (Math.round(v * 100) / 100).toFixed(2); }

// ---------- Table extraction ----------
// pages: [{items:[{str,x,y,w,h}]}]  ->  {headers:[...], rows:[{cells:[...], page, section}], meta}
export function extractTable(rawPages) {
  const pages = rawPages.map(p => ({ lines: groupLines(p.items) }));
  const header = findHeader(pages);
  let all = []; pages.forEach(p => p.lines.forEach(l => all.push(l)));
  if (!all.length) return { headers: [], rows: [], meta: { reason: "no-text" } };
  const xmin = Math.min(...all.flatMap(l => l.frags.map(f => f.x))) - 1;
  const xmax = Math.max(...all.flatMap(l => l.frags.map(f => f.x + f.w))) + 1;

  let blocks, headers, headerKey = null;
  if (header) {
    const bl = splitBlocks(header.cells);
    headers = bl[0].map(c => c.str);
    headerKey = header.labels.map(normLabel).join("|");
    blocks = bl.map((cells, bi) => {
      const lo = bi === 0 ? xmin : (bl[bi - 1][bl[bi - 1].length - 1].x + bl[bi - 1][bl[bi - 1].length - 1].w + cells[0].x) / 2;
      const hi = bi === bl.length - 1 ? xmax : (cells[cells.length - 1].x + cells[cells.length - 1].w + bl[bi + 1][0].x) / 2;
      return { lo, hi, cells };
    });
  } else {
    blocks = [{ lo: xmin, hi: xmax, cells: null }];
  }

  // Candidate data lines: everything after the header on its page, and on later pages
  // everything after a repeated header (or the whole page when it has no header).
  const cand = [];
  pages.forEach((p, pi) => {
    if (header && pi < header.pageIndex) return;
    let start = 0;
    const hIdx = p.lines.findIndex(l => headerKey && l.frags.map(f => normLabel(f.str)).join("|") === headerKey);
    if (hIdx >= 0) start = hIdx + 1;
    p.lines.slice(start).forEach(l => cand.push({ l, pi }));
  });

  // Bands per block
  for (const b of blocks) {
    const sub = cand.map(({ l }) => ({ frags: l.frags.filter(f => f.x + f.w / 2 >= b.lo && f.x + f.w / 2 < b.hi) })).filter(l => l.frags.length);
    if (b.cells) b.bounds = bandsFromHeader(b.cells, sub.filter(l => l.frags.length >= 2), xmin, xmax);
    else { const r = bandsFromData(sub, xmin, xmax); b.bounds = r.bounds; }
  }
  const ncols = blocks[0].bounds.length + 1;
  if (!headers) headers = Array.from({ length: ncols }, (_, i) => "Column " + (i + 1));

  // Assign and classify per block (block 1 rows of a page before block 2 rows).
  const lineRecs = [];
  for (const b of blocks) {
    const byPage = new Map();
    for (const { l, pi } of cand) {
      const frags = l.frags.filter(f => f.x + f.w / 2 >= b.lo && f.x + f.w / 2 < b.hi);
      if (!frags.length) continue;
      if (!byPage.has(pi)) byPage.set(pi, []);
      byPage.get(pi).push({ cells: assign(frags, b.bounds, b.lo, b.hi), y: l.y, fs: l.fs, pi });
    }
    for (const [pi, recs] of byPage) lineRecs.push({ pi, bi: blocks.indexOf(b), recs });
  }
  lineRecs.sort((a, b) => a.pi - b.pi || a.bi - b.bi);

  // Money columns
  const flat = lineRecs.flatMap(g => g.recs);
  const moneyCols = [];
  for (let c = 0; c < ncols; c++) {
    const vals = flat.map(r => r.cells[c]).filter(Boolean);
    const m = vals.filter(looksMoney).length;
    if (vals.length && m / vals.length >= 0.5 && m >= 2) moneyCols.push(c);
  }
  const numFmt = detectNumberFormat(moneyCols.flatMap(c => flat.map(r => r.cells[c]).filter(Boolean)));
  const hdrNorm = headers.map(normLabel);

  const rows = []; const skipped = []; const lastSection = {};
  for (const g of lineRecs) {
    let prev = null, pendingSection = null;
    g.recs.forEach((r, i) => {
      const filled = r.cells.filter(Boolean).length;
      const joined = r.cells.filter(Boolean).join(" ");
      const isHeaderAgain = r.cells.map(normLabel).filter(Boolean).join("|") === hdrNorm.join("|");
      const hasMoney = moneyCols.some(c => looksMoney(r.cells[c]));
      const isRow = moneyCols.length ? (hasMoney && filled >= 2) : filled >= Math.max(2, Math.ceil(ncols * 0.6));
      if (isHeaderAgain) { prev = null; return; }
      if (isRow) {
        const row = { cells: r.cells.slice(), page: r.pi + 1, section: pendingSection || lastSection[g.bi] || null, y: r.y, fs: r.fs };
        rows.push(row); prev = row; pendingSection = null; lastSection[g.bi] = row.section; return;
      }
      if (/^(page\s*\d+(\s*(of|\/)\s*\d+)?|\d+\s*(of|\/)\s*\d+|-\s*\d+\s*-)$/i.test(joined.trim())) { skipped.push(joined); return; }
      // continuation of a wrapped cell: close below previous row, no money, 1-2 cells
      if (prev && !hasMoney && filled <= 2 && (prev.y - r.y) < prev.fs * 1.9) {
        r.cells.forEach((v, c) => { if (v) prev.cells[c] = prev.cells[c] ? prev.cells[c] + " " + v : v; });
        prev.y = r.y; return;
      }
      if (filled === 1 && joined.length <= 60 && i + 1 < g.recs.length) { pendingSection = joined.replace(/:$/, "").trim(); prev = null; return; }
      skipped.push(joined); prev = null;
    });
  }
  rows.forEach(r => { delete r.y; delete r.fs; });
  return { headers, rows, meta: { moneyCols, numFmt, blocks: blocks.length, headerFound: !!header, pages: pages.length, skipped } };
}

// ---------- Mapping ----------
export function guessMapping(headers, rows, moneyCols = []) {
  const used = new Set(); const map = headers.map(() => "ignore");
  // English first, then Spanish / German / Portuguese stems. Headers are matched after accent folding.
  const rules = [
    ["barcode", /\b(upc|ean|gtin|barcode|isbn|c[oó]digo de barras|strichcode)\b/i],
    ["compare", /\b(compare|was|original|msrp|srp|rrp|retail|list|pvp|uvp|pvpr)\b|precio (de )?venta al publico|preco (de )?venda sugerido|unverbindliche/i],
    ["cost", /\b(cost|wholesale|dealer|net|your price|trade|unit price|each|ea|coste|costo|custo|neto|netto|ek|mayorista|atacado|einkauf\w*|haendler\w*|handler\w*|distribuidor)\b/i],
    ["price", /\b(price|sell|sale|precio|preco|preis|vk|verkaufspreis|venta|venda)\b/i],
    ["sku", /(\bsku\b|#|\bcode\b|\bpart\b|\bmodel\b|\bref\b|\bstyle\b|\bitem\b(?!\s*desc)|\bart\b|\bno\b|\bnr\b|\bnumber\b|\breferencia\b|\bcodigo\b|\bartikelnummer\b|\bartikel ?nr\b|\bmodelo\b|\bcod\b)/i],
    ["option", /\b(size|colou?r|variant|option|finish|flavou?r|talla|tamano|tamanho|groesse|grosse|farbe|cor|variante|opcion|opcao)\b/i],
    ["vendor", /\b(vendor|brand|manufacturer|mfr|maker|marca|marke|hersteller|fabricante)\b/i],
    ["type", /\b(category|type|group|department|class|categoria|kategorie|tipo|familia|warengruppe|gruppe)\b/i],
    ["qty", /\b(qty|quantity|stock|on hand|available|inventory|cantidad|quantidade|menge|bestand|lager|existencias|estoque|cant)\b/i],
    ["tags", /\b(tags?|etiquetas?|schlagworte?)\b/i],
    ["title", /\b(name|title|product|description|desc|item description|nombre|nome|producto|produto|descripcion|descricao|bezeichnung|beschreibung|artikelbezeichnung|titulo)\b/i],
  ];
  const fold = (h) => String(h || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\u00df/g, "ss").replace(/[._\-/]+/g, " ");
  headers.forEach((h0, i) => {
    const h = fold(h0);
    if (/\b(pack|moq|min|uom|case|weight|unit of|peso|gewicht|embalaje|embalagem|vpe|unidad de venta)\b/i.test(h)) return;
    for (const [f, re] of rules) if (!used.has(f) && re.test(h)) {
      if (["price", "cost", "compare"].includes(f) && moneyCols.length && !moneyCols.includes(i)) continue;
      map[i] = f; used.add(f); break;
    }
  });
  // second descriptive column -> description
  headers.forEach((h, i) => { if (map[i] === "ignore" && used.has("title") && !used.has("description") && /\b(desc|description|details|descripcion|descricao|beschreibung|detalles|detalhes)\b/i.test(fold(h))) { map[i] = "description"; used.add("description"); } });
  // If there is a compare (MSRP) and a cost but no explicit sell price, use MSRP as the sell price.
  if (!used.has("price") && used.has("compare") && used.has("cost")) { map[map.indexOf("compare")] = "price"; }
  else if (!used.has("price") && used.has("compare") && !used.has("cost")) { map[map.indexOf("compare")] = "price"; }
  // Unlabelled money columns
  if (!map.some(m => ["price", "cost"].includes(m))) { const c = moneyCols.find(c => map[c] === "ignore"); if (c != null) map[c] = "price"; }
  if (!map.includes("title")) { const c = headers.findIndex((_, i) => map[i] === "ignore" && rows.some(r => /[a-z]{3,}\s+[a-z]{2,}/i.test(r.cells[i] || ""))); if (c >= 0) map[c] = "title"; }
  return map;
}

// ---------- Products ----------
export function slugify(s) {
  return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 200) || "product";
}
function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

// opts: {numFmt, vendor, optionName, markup, round99, useSections, status}
export function buildProducts(rows, map, opts = {}) {
  const get = (r, f) => { const i = map.indexOf(f); return i >= 0 ? (r.cells[i] || "").trim() : ""; };
  const fmt = opts.numFmt || "us"; const items = []; const warnings = []; const warnCodes = [];
  rows.forEach((r, n) => {
    const title = get(r, "title") || get(r, "description") || get(r, "sku");
    if (!title) { warnings.push(`Row ${n + 1}: no title, skipped`); warnCodes.push({ code: "noTitle", row: n + 1 }); return; }
    const cost = parseMoney(get(r, "cost"), fmt);
    let price = parseMoney(get(r, "price"), fmt);
    const compare = parseMoney(get(r, "compare"), fmt);
    if (price == null && cost != null && opts.markup) {
      price = cost * opts.markup; if (opts.round99) price = Math.max(0.99, Math.ceil(price) - 0.01);
    }
    if (price == null) { warnings.push(`Row ${n + 1} (${title.slice(0, 40)}): no price`); warnCodes.push({ code: "noPrice", row: n + 1, title: title.slice(0, 40) }); }
    const qtyRaw = get(r, "qty").replace(/[^\d-]/g, "");
    items.push({
      title, sku: get(r, "sku"), description: map.includes("title") ? get(r, "description") : "",
      price, cost, compare: compare != null && price != null && compare > price ? compare : null,
      vendor: get(r, "vendor") || opts.vendor || "", barcode: get(r, "barcode").replace(/\s+/g, ""),
      type: get(r, "type") || (opts.useSections && r.section) || "", tags: get(r, "tags"),
      option: get(r, "option"), qty: qtyRaw ? parseInt(qtyRaw, 10) : null,
    });
  });
  // group variants by title when an option column is mapped
  const groups = []; const byKey = new Map(); const handles = new Map();
  for (const it of items) {
    const key = it.option ? "t:" + it.title.toLowerCase() : "u:" + groups.length;
    if (it.option && byKey.has(key)) { byKey.get(key).variants.push(it); continue; }
    let h = slugify(it.title);
    if (handles.has(h)) { h = slugify(it.title + "-" + (it.sku || handles.get(h) + 1)); }
    while (handles.has(h)) h += "-x";
    handles.set(h, 1);
    const g = { handle: h, variants: [it] }; groups.push(g); byKey.set(key, g);
  }
  return { groups, warnings, warnCodes, optionName: opts.optionName || "Size", status: opts.status || "draft" };
}

// ---------- CSV ----------
export function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCSV(headers, records) {
  return [headers, ...records.map(r => headers.map(h => r[h]))].map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function shopifyRecords(P, legacy = false) {
  const recs = [];
  for (const g of P.groups) {
    const multi = g.variants.length > 1 || !!g.variants[0].option;
    g.variants.forEach((v, i) => {
      const first = i === 0;
      const body = first && v.description ? "<p>" + esc(v.description) + "</p>" : "";
      const tracked = v.qty != null;
      if (!legacy) recs.push({
        "Title": first ? v.title : "", "URL handle": g.handle, "Description": body,
        "Vendor": first ? v.vendor : "", "Product category": "", "Type": first ? v.type : "", "Tags": first ? v.tags : "",
        "Published on online store": first ? (P.status === "active" ? "TRUE" : "FALSE") : "",
        "Status": first ? P.status : "", "SKU": v.sku, "Variant Barcodes": v.barcode,
        "Option1 name": multi && first ? P.optionName : "", "Option1 value": multi ? (v.option || "Default") : "",
        "Price": fmtMoney(v.price), "Compare-at price": fmtMoney(v.compare), "Cost per item": fmtMoney(v.cost),
        "Charge tax": "TRUE", "Inventory tracker": tracked ? "shopify" : "", "Inventory quantity": tracked ? v.qty : "",
        "Continue selling when out of stock": "DENY", "Requires shipping": "TRUE", "Fulfillment service": "manual",
        "Gift card": first ? "FALSE" : "",
      });
      else recs.push({
        "Handle": g.handle, "Title": first ? v.title : "", "Body (HTML)": body, "Vendor": first ? v.vendor : "",
        "Product Category": "", "Type": first ? v.type : "", "Tags": first ? v.tags : "",
        "Published": first ? (P.status === "active" ? "TRUE" : "FALSE") : "",
        "Option1 Name": first ? (multi ? P.optionName : "Title") : "", "Option1 Value": multi ? (v.option || "Default") : "Default Title",
        "Variant SKU": v.sku, "Variant Inventory Tracker": tracked ? "shopify" : "", "Variant Inventory Qty": tracked ? v.qty : "",
        "Variant Inventory Policy": "deny", "Variant Fulfillment Service": "manual", "Variant Price": fmtMoney(v.price),
        "Variant Compare At Price": fmtMoney(v.compare), "Variant Requires Shipping": "TRUE", "Variant Taxable": "TRUE",
        "Variant Barcode": v.barcode, "Gift Card": first ? "FALSE" : "", "Cost per item": fmtMoney(v.cost),
        "Status": first ? P.status : "",
      });
    });
  }
  return recs;
}

export function wooRecords(P) {
  const recs = []; const pub = P.status === "active" ? "1" : "-1";
  const base = (v) => ({
    "GTIN, UPC, EAN, or ISBN": v.barcode, "Tax status": "taxable",
    "In stock?": v.qty == null ? "1" : (v.qty > 0 ? "1" : "0"), "Stock": v.qty == null ? "" : v.qty,
    "Regular price": fmtMoney(v.compare != null ? v.compare : v.price), "Sale price": v.compare != null ? fmtMoney(v.price) : "",
  });
  for (const g of P.groups) {
    const v0 = g.variants[0];
    if (!v0.option) {
      recs.push({ ...base(v0), "Type": "simple", "SKU": v0.sku, "Name": v0.title, "Published": pub, "Visibility in catalog": "visible",
        "Description": v0.description, "Categories": v0.type, "Tags": v0.tags });
      continue;
    }
    const parentSku = g.handle;
    recs.push({ "Type": "variable", "SKU": parentSku, "Name": v0.title, "Published": pub, "Visibility in catalog": "visible",
      "Description": v0.description, "Tax status": "taxable", "In stock?": "1", "Categories": v0.type, "Tags": v0.tags,
      "Attribute 1 name": P.optionName, "Attribute 1 value(s)": g.variants.map(v => v.option.replace(/,/g, "\\,")).join(", "),
      "Attribute 1 visible": "1", "Attribute 1 global": "0" });
    g.variants.forEach(v => recs.push({ ...base(v), "Type": "variation", "SKU": v.sku, "Name": v.title + " - " + v.option,
      "Published": "1", "Parent": parentSku, "Attribute 1 name": P.optionName, "Attribute 1 value(s)": v.option, "Attribute 1 global": "0" }));
  }
  return recs;
}

export function buildCSV(P, platform) {
  if (platform === "woo") return toCSV(WOO_HEADERS, wooRecords(P));
  if (platform === "shopify-legacy") return toCSV(SHOPIFY_LEGACY_HEADERS, shopifyRecords(P, true));
  return toCSV(SHOPIFY_HEADERS, shopifyRecords(P, false));
}

// Free tier: keep the first `limit` products (all variants of a kept product stay together).
export function limitProducts(P, limit) {
  if (!limit || P.groups.length <= limit) return { ...P, limited: false };
  return { ...P, groups: P.groups.slice(0, limit), limited: true };
}
