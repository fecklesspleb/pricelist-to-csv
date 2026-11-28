// sheet.js: read CSV / TSV text and .xlsx workbooks locally in the browser. No network. MIT License.
// XLSX is unzipped with the browser's built-in DecompressionStream("deflate-raw") and read with DOMParser.
import { looksMoney, detectNumberFormat, isHeaderWord } from "./core.js";

// ---------- CSV ----------
export function sniffDelimiter(text) {
  const sample = text.slice(0, 20000).split(/\r?\n/).filter(l => l.trim()).slice(0, 10);
  let best = ",", bestScore = -1;
  for (const d of [",", ";", "\t", "|"]) {
    const counts = sample.map(l => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; });
    if (!counts.length || !counts[0]) continue;
    const same = counts.filter(c => c === counts[0]).length;
    const score = counts[0] * 10 + same;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function parseCSV(text, delim) {
  text = String(text).replace(/^\uFEFF/, "");
  if (!delim) delim = sniffDelimiter(text);
  const rows = []; let row = [], cell = "", q = false, i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === "") { q = true; i++; continue; }
    if (ch === delim) { row.push(cell); cell = ""; i++; continue; }
    if (ch === "\r" || ch === "\n") {
      row.push(cell); rows.push(row); row = []; cell = "";
      if (ch === "\r" && text[i + 1] === "\n") i++;
      i++; continue;
    }
    cell += ch; i++;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && !rows[rows.length - 1].some(c => c.trim() !== "")) rows.pop(); // keep inner blank rows so row numbers match the file
  return rows;
}

// Decode bytes as UTF-8; fall back to Windows-1252 when the bytes are not valid UTF-8 (common for Excel "CSV").
export function decodeText(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); }
  catch { return new TextDecoder("windows-1252").decode(u8); }
}

// ---------- ZIP (central directory) ----------
async function inflateRaw(u8) {
  const ds = new DecompressionStream("deflate-raw");
  const out = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}

export async function unzip(buf, want = () => true) {
  const u8 = new Uint8Array(buf); const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not-zip");
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const files = new Map(); const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("bad-zip");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const lnl = dv.getUint16(off + 26, true), lxl = dv.getUint16(off + 28, true);
    const data = u8.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, await inflateRaw(data));
    else throw new Error("zip-method-" + method);
  }
  return files;
}

// ---------- XLSX ----------
const xml = (u8) => new DOMParser().parseFromString(new TextDecoder().decode(u8), "application/xml");
const tags = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
function colIndex(ref) { const m = /^([A-Z]+)/i.exec(ref || ""); if (!m) return -1; let n = 0; for (const ch of m[1].toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
export function normNumber(v) {
  if (/^-?\d+$/.test(v)) return v;                       // keep integers (codes, barcodes) exactly
  const n = Number(v); if (!Number.isFinite(n)) return v;
  return String(Number(n.toPrecision(12)));
}
function textOf(si) { return tags(si, "t").filter(t => t.parentNode.localName !== "rPh").map(t => t.textContent).join(""); }

export function isZip(buf) { const u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return u[0] === 0x50 && u[1] === 0x4b && u[2] === 3 && u[3] === 4; }
export function isOldXls(buf) { const u = new Uint8Array(buf, 0, Math.min(8, buf.byteLength)); return u[0] === 0xd0 && u[1] === 0xcf && u[2] === 0x11 && u[3] === 0xe0; }

// Returns { sheets: [{name, rows: string[][]}] }
export async function readXlsx(buf) {
  const files = await unzip(buf, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
  const wb = files.get("xl/workbook.xml"); if (!wb) throw new Error("not-xlsx");
  const rels = new Map();
  const relDoc = files.get("xl/_rels/workbook.xml.rels");
  if (relDoc) for (const r of tags(xml(relDoc), "Relationship")) rels.set(r.getAttribute("Id"), r.getAttribute("Target"));
  const ss = files.has("xl/sharedStrings.xml") ? tags(xml(files.get("xl/sharedStrings.xml")), "si").map(textOf) : [];
  const sheets = [];
  for (const s of tags(xml(wb), "sheet")) {
    const rid = s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || s.getAttribute("r:id");
    let target = rels.get(rid) || ""; target = target.replace(/^\/?xl\//, "").replace(/^\//, "");
    const data = files.get("xl/" + target); if (!data) continue;
    const rows = [];
    for (const r of tags(xml(data), "row")) {
      const rn = parseInt(r.getAttribute("r"), 10); const idx = Number.isFinite(rn) ? rn - 1 : rows.length;
      const out = []; let next = 0;
      for (const c of tags(r, "c")) {
        let ci = colIndex(c.getAttribute("r")); if (ci < 0) ci = next; next = ci + 1;
        const t = c.getAttribute("t"); const vEl = tags(c, "v")[0]; const v = vEl ? vEl.textContent : "";
        let val = "";
        if (t === "s") val = ss[parseInt(v, 10)] ?? "";
        else if (t === "inlineStr") { const is = tags(c, "is")[0]; val = is ? textOf(is) : ""; }
        else if (t === "str") val = v;
        else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
        else if (t === "e") val = "";
        else val = v === "" ? "" : normNumber(v);
        out[ci] = val;
      }
      rows[idx] = Array.from(out, x => x ?? "");
    }
    sheets.push({ name: s.getAttribute("name") || "Sheet", rows: Array.from(rows, r => r || []) }); // blank rows kept so row numbers match Excel
  }
  return { sheets };
}

// ---------- 2D grid -> table for the mapper ----------
const NOT_MONEY = /\b(qty|quantity|stock|ean|upc|gtin|barcode|isbn|sku|code|pack|moq|min|weight|cantidad|quantidade|menge|bestand|lager|existencias|estoque|codigo|referencia|artikelnummer|gewicht|peso)\b/i;
const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const isNum = (s) => /^-?\d+([.,]\d+)?$/.test(String(s).trim()) || /^-?\d{1,3}([.,'\s]\d{3})+([.,]\d+)?$/.test(String(s).trim());

export function gridToTable(grid) {
  const g = grid.map(r => r.map(c => String(c ?? "").trim()));
  let hi = -1, bestHits = 0;
  for (let i = 0; i < Math.min(30, g.length); i++) {
    const filled = g[i].filter(Boolean);
    if (filled.length < 2) continue;
    const hits = filled.filter(c => isHeaderWord(c) && !/\d{3,}/.test(c)).length;
    if (hits >= 2 && hits > bestHits) { hi = i; bestHits = hits; if (hits / filled.length >= 0.6) break; }
  }
  if (hi < 0) hi = g.findIndex(r => r.filter(Boolean).length >= 2 && r.filter(Boolean).every(c => !isNum(c)));
  const ncols = Math.max(0, ...g.map(r => r.length));
  let headers = hi >= 0 ? Array.from({ length: ncols }, (_, i) => g[hi][i] || "") : Array.from({ length: ncols }, () => "");
  const body = g.slice(hi + 1);
  const keep = headers.map((h, i) => !!h || body.some(r => r[i]));
  const cols = keep.map((k, i) => k ? i : -1).filter(i => i >= 0);
  headers = cols.map((i, n) => headers[i] || "Column " + (n + 1));
  const rows = []; let pending = null;
  const minFilled = Math.min(2, cols.length);
  body.forEach((r, k) => {
    const cells = cols.map(i => r[i] || "");
    const filled = cells.filter(Boolean).length;
    if (!filled) return;
    if (cells.map(fold).join("|") === headers.map(fold).join("|")) return;
    if (filled >= minFilled) { rows.push({ cells, page: 1, section: pending }); return; }
    const next = body.slice(k + 1).find(x => cols.some(i => x[i]));
    if (filled === 1 && next && cols.filter(i => next[i]).length >= 2) pending = cells.find(Boolean).replace(/:$/, "");
  });
  const moneyCols = [];
  cols.forEach((_, c) => {
    if (NOT_MONEY.test(fold(headers[c]))) return;
    const vals = rows.map(r => r.cells[c]).filter(Boolean);
    const m = vals.filter(v => looksMoney(v) || isNum(v)).length;
    if (vals.length && m / vals.length >= 0.5 && m >= 1) moneyCols.push(c);
  });
  const numFmt = detectNumberFormat(moneyCols.flatMap(c => rows.map(r => r.cells[c]).filter(Boolean)));
  return { headers, rows, meta: { moneyCols, numFmt, blocks: 1, headerFound: hi >= 0, pages: 1, headerRow: hi + 1, skipped: [] } };
}

// High-level: ArrayBuffer + file name -> { sheets:[{name, table}] }
export async function readSpreadsheet(buf, name = "") {
  if (isOldXls(buf)) throw new Error("old-xls");
  if (isZip(buf)) {
    const { sheets } = await readXlsx(buf);
    return { kind: "xlsx", sheets: sheets.map(s => ({ name: s.name, table: gridToTable(s.rows) })) };
  }
  const text = decodeText(buf);
  if (/[\u0000-\u0008]/.test(text.slice(0, 2000))) throw new Error("not-text");
  return { kind: "csv", sheets: [{ name: name || "CSV", table: gridToTable(parseCSV(text)) }] };
}
