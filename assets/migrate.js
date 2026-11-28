// migrate.js: WooCommerce <-> Shopify product CSV conversion. Pure functions (no DOM, no network). MIT License.
import { parseCSV } from "./sheet.js";
import { slugify, fmtMoney, toCSV, parseMoney, detectNumberFormat } from "./core.js";

// Shopify current product CSV template columns used here, in template order (see NOTES.md).
export const SHOPIFY_MIGRATE_HEADERS = [
  "Title", "URL handle", "Description", "Vendor", "Product category", "Type", "Tags", "Published on online store", "Status",
  "SKU", "Variant Barcodes", "Option1 name", "Option1 value", "Option2 name", "Option2 value", "Option3 name", "Option3 value",
  "Price", "Compare-at price", "Cost per item", "Charge tax", "Inventory tracker", "Inventory quantity",
  "Continue selling when out of stock", "Weight value (grams)", "Weight unit for display", "Requires shipping",
  "Fulfillment service", "Product image URL", "Image position", "Variant image URL", "Gift card",
];
export const WOO_WEIGHT_UNITS = { kg: 1000, g: 1, lbs: 453.59237, oz: 28.349523125 };
export function wooMigrateHeaders(weightUnit = "kg") {
  const h = ["Type", "SKU", "GTIN, UPC, EAN, or ISBN", "Name", "Published", "Visibility in catalog", "Short description",
    "Description", "Tax status", "In stock?", "Stock", "Backorders allowed?", `Weight (${weightUnit})`, "Sale price", "Regular price",
    "Categories", "Tags", "Images", "Parent"];
  for (let k = 1; k <= 3; k++) h.push(`Attribute ${k} name`, `Attribute ${k} value(s)`, `Attribute ${k} visible`, `Attribute ${k} global`);
  return h;
}

// ---------- detection ----------
export function detectFormat(headers) {
  const H = new Set(headers.map(h => h.trim()));
  if (H.has("Regular price") || (H.has("Type") && H.has("Parent") && H.has("Name"))) return "woo";
  if (H.has("URL handle") || H.has("Handle")) return "shopify";
  return null;
}

function rowsToObjects(grid) {
  const headers = grid[0].map(h => h.replace(/^\uFEFF/, "").trim());
  return { headers, rows: grid.slice(1).map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()]))) };
}

// ---------- Shopify export -> model ----------
const SA = {
  handle: ["URL handle", "Handle"], title: ["Title"], body: ["Description", "Body (HTML)"], vendor: ["Vendor"], type: ["Type"],
  category: ["Product category", "Product Category"], tags: ["Tags"], published: ["Published on online store", "Published"],
  status: ["Status"], sku: ["SKU", "Variant SKU"], barcode: ["Variant Barcodes", "Barcodes", "Variant Barcode", "Barcode"],
  price: ["Price", "Variant Price"], compare: ["Compare-at price", "Variant Compare At Price"], cost: ["Cost per item"],
  taxable: ["Charge tax", "Variant Taxable"], tracker: ["Inventory tracker", "Variant Inventory Tracker"],
  qty: ["Inventory quantity", "Variant Inventory Qty"], policy: ["Continue selling when out of stock", "Variant Inventory Policy"],
  grams: ["Weight value (grams)", "Variant Grams"], shipping: ["Requires shipping", "Variant Requires Shipping"],
  image: ["Product image URL", "Image Src"], imagePos: ["Image position", "Image Position"], vimage: ["Variant image URL", "Variant Image"],
  giftcard: ["Gift card", "Gift Card"],
};
const pick = (r, keys) => { for (const k of keys) if (r[k] != null && r[k] !== "") return r[k]; return ""; };
const truthy = (s) => /^(true|yes|1|y)$/i.test(String(s).trim());
const num = (s, fmt) => { const v = parseMoney(s, fmt); return v; };

export function parseShopify(objs, headers) {
  const fmt = detectNumberFormat(objs.flatMap(r => [pick(r, SA.price), pick(r, SA.compare), pick(r, SA.cost)]).filter(Boolean));
  const products = []; const byHandle = new Map(); const warnings = [];
  objs.forEach((r, n) => {
    const handle = pick(r, SA.handle);
    if (!handle) { warnings.push({ code: "noHandle", row: n + 2 }); return; }
    let p = byHandle.get(handle);
    if (!p) {
      const status = (pick(r, SA.status) || (truthy(pick(r, SA.published)) ? "active" : "draft")).toLowerCase();
      p = { handle, title: pick(r, SA.title) || handle, bodyHtml: pick(r, SA.body), vendor: pick(r, SA.vendor), type: pick(r, SA.type),
        category: pick(r, SA.category), tags: splitList(pick(r, SA.tags)), status: status === "active" ? "active" : "draft",
        images: [], options: [], variants: [], giftCard: truthy(pick(r, SA.giftcard)) };
      for (let k = 1; k <= 3; k++) { const nm = pick(r, [`Option${k} name`, `Option${k} Name`]); if (nm) p.options[k - 1] = nm; }
      byHandle.set(handle, p); products.push(p);
    }
    const img = pick(r, SA.image);
    if (img) p.images.push({ url: img, pos: parseInt(pick(r, SA.imagePos), 10) || p.images.length + 1 });
    const vals = [1, 2, 3].map(k => pick(r, [`Option${k} value`, `Option${k} Value`]));
    const isVariant = vals.some(Boolean) || pick(r, SA.sku) || pick(r, SA.price);
    if (!isVariant) return;
    const tracked = !!pick(r, SA.tracker) || (pick(r, SA.qty) !== "" && !SA.tracker.some(k => k in r));
    const q = pick(r, SA.qty);
    p.variants.push({
      sku: pick(r, SA.sku), price: num(pick(r, SA.price), fmt), compare: num(pick(r, SA.compare), fmt), cost: num(pick(r, SA.cost), fmt),
      barcode: pick(r, SA.barcode).replace(/^'/, ""), qty: tracked && q !== "" ? parseInt(q, 10) : null,
      backorder: /^(continue|true)$/i.test(pick(r, SA.policy)), grams: pick(r, SA.grams) === "" ? null : Number(pick(r, SA.grams)),
      shipping: pick(r, SA.shipping) === "" ? true : truthy(pick(r, SA.shipping)),
      taxable: pick(r, SA.taxable) === "" ? true : truthy(pick(r, SA.taxable)),
      opts: vals, image: pick(r, SA.vimage),
    });
  });
  for (const p of products) {
    p.images.sort((a, b) => a.pos - b.pos); p.images = [...new Set(p.images.map(i => i.url))];
    // "Title / Default Title" means a product with no real options.
    if (p.options.length === 1 && /^title$/i.test(p.options[0]) && p.variants.length <= 1) { p.options = []; p.variants.forEach(v => v.opts = ["", "", ""]); }
    if (!p.variants.length) warnings.push({ code: "noVariants", title: p.title });
    if (p.giftCard) warnings.push({ code: "giftCard", title: p.title });
  }
  return { products: products.filter(p => p.variants.length && !p.giftCard), warnings, source: "shopify",
    flavor: headers.includes("URL handle") ? "current" : "legacy" };
}

// ---------- WooCommerce export -> model ----------
// Split a Woo list ("a, b, c"); "\," is an escaped comma inside one value.
export function splitList(s) {
  if (!s) return [];
  return String(s).split(/(?<!\\),/).map(x => x.replace(/\\,/g, ",").trim()).filter(Boolean);
}
function htmlBody(s) {
  s = String(s || "").replace(/\\n/g, "\n").replace(/\r\n?/g, "\n").trim();
  if (!s) return "";
  if (/<\/?(p|div|ul|ol|li|br|h\d|table|span|strong|em|a)\b/i.test(s)) return s;
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return s.split(/\n{2,}/).map(par => "<p>" + esc(par).replace(/\n/g, "<br>") + "</p>").join("");
}

export function parseWoo(objs, headers, o = {}) {
  const prices = objs.flatMap(r => [r["Regular price"], r["Sale price"]]).filter(Boolean);
  const fmt = detectNumberFormat(prices);
  const wHead = headers.find(h => /^Weight \((kg|g|lbs|oz)\)$/i.test(h));
  const wFactor = wHead ? WOO_WEIGHT_UNITS[/\((\w+)\)/.exec(wHead)[1].toLowerCase()] : null;
  const wUnit = wHead ? /\((\w+)\)/.exec(wHead)[1].toLowerCase() : null;
  const displayUnit = { kg: "kg", g: "g", lbs: "lb", oz: "oz" }[wUnit] || "kg";
  const warnings = []; const products = []; const parents = new Map();
  const handles = new Set();
  const mkHandle = (name) => { let h = slugify(name); const base = h; let i = 2; while (handles.has(h)) h = base + "-" + i++; handles.add(h); return h; };
  const attrs = (r) => { const a = []; for (let k = 1; k <= 50; k++) { const nm = r[`Attribute ${k} name`]; if (nm === undefined) break; if (nm) a.push({ name: nm, values: splitList(r[`Attribute ${k} value(s)`]), raw: r[`Attribute ${k} value(s)`] || "" }); } return a; };
  const priceOf = (r) => {
    const reg = num(r["Regular price"], fmt), sale = num(r["Sale price"], fmt);
    if (sale != null && reg != null && sale < reg) return { price: sale, compare: reg };
    return { price: reg != null ? reg : sale, compare: null };
  };
  const stockOf = (r) => ({ qty: r["Stock"] !== "" && r["Stock"] != null && /^-?\d+(\.0+)?$/.test(r["Stock"]) ? parseInt(r["Stock"], 10) : null,
    backorder: /^(1|notify|yes)$/i.test(r["Backorders allowed?"] || "") });
  const gramsOf = (r) => wHead && r[wHead] !== "" && r[wHead] != null ? Math.round(Number(String(r[wHead]).replace(",", ".")) * wFactor) : null;
  const cats = (r) => splitList(r["Categories"]);
  objs.forEach((r, n) => {
    const types = String(r["Type"] || "").toLowerCase().split(/\s*,\s*/);
    const kind = types[0];
    if (kind === "variation") return;
    if (kind !== "simple" && kind !== "variable") { warnings.push({ code: "skipType", type: kind || "?", title: r["Name"] }); return; }
    const c = cats(r); const leaf = c.length ? c[0].split(">").pop().trim() : "";
    const tags = splitList(r["Tags"]);
    if (o.catsAsTags !== false) for (const x of c) { const l = x.split(">").pop().trim(); if (l && !tags.includes(l)) tags.push(l); }
    const p = { handle: mkHandle(r["Name"] || r["SKU"] || "product"), title: r["Name"] || r["SKU"], bodyHtml: htmlBody(r["Description"] || r["Short description"]),
      vendor: "", type: leaf, category: "", tags, status: r["Published"] === "1" ? "active" : "draft", images: splitList(r["Images"]),
      options: [], variants: [], wooAttrs: attrs(r), weightDisplay: displayUnit };
    const virtual = types.includes("virtual");
    if (kind === "simple") {
      p.variants.push({ sku: r["SKU"], ...priceOf(r), cost: null, barcode: r["GTIN, UPC, EAN, or ISBN"] || "", ...stockOf(r),
        grams: gramsOf(r), shipping: !virtual, taxable: (r["Tax status"] || "taxable") === "taxable", opts: ["", "", ""], image: "" });
    } else {
      const used = p.wooAttrs.filter(a => a.values.length);
      if (used.length > 3) warnings.push({ code: "tooManyOptions", title: p.title, n: used.length });
      p.options = used.slice(0, 3).map(a => a.name);
      p._attrValues = used.slice(0, 3).map(a => a.values);
      p._virtual = virtual; p._row = r;
    }
    products.push(p);
    if (r["ID"]) parents.set("id:" + r["ID"], p);
    if (r["SKU"]) parents.set(r["SKU"], p);
  });
  objs.forEach((r) => {
    if (String(r["Type"] || "").toLowerCase().split(/\s*,\s*/)[0] !== "variation") return;
    const p = parents.get(r["Parent"]) || parents.get(String(r["Parent"]).replace(/^id:/, ""));
    if (!p || !p.options) { warnings.push({ code: "orphan", sku: r["SKU"] || r["Name"] }); return; }
    const va = attrs(r);
    let combos = [[]]; const anyIdx = [];
    p.options.forEach((name, k) => {
      const a = va.find(x => x.name.toLowerCase() === name.toLowerCase());
      const v = a && a.values.length ? [a.values.join(", ")] : p._attrValues[k];
      if (!(a && a.values.length)) { anyIdx.push(k); warnings.push({ code: "anyExpanded", title: p.title, option: name }); }
      combos = combos.flatMap(cmb => v.map(x => [...cmb, x]));
    });
    const types = String(r["Type"] || "").toLowerCase();
    const parentRow = p._row || {};
    combos.forEach((cmb) => {
      const opts = [cmb[0] || "", cmb[1] || "", cmb[2] || ""];
      const sku = combos.length > 1 && r["SKU"] ? r["SKU"] + "-" + slugify(anyIdx.map(k => cmb[k]).join("-")) : r["SKU"];
      const st = stockOf(r);
      p.variants.push({ sku, ...priceOf(r), cost: null, barcode: r["GTIN, UPC, EAN, or ISBN"] || "", ...st,
        grams: gramsOf(r) ?? gramsOf(parentRow), shipping: !(types.includes("virtual") || p._virtual),
        taxable: ((r["Tax status"] || parentRow["Tax status"] || "taxable") === "taxable"), opts, image: splitList(r["Images"])[0] || "" });
    });
  });
  const out = [];
  for (const p of products) {
    delete p._row; delete p._attrValues; delete p._virtual; delete p.wooAttrs;
    if (!p.variants.length) { warnings.push({ code: "noVariants", title: p.title }); continue; }
    if (p.variants.some(v => v.price == null)) warnings.push({ code: "noPrice", title: p.title });
    out.push(p);
  }
  // collapse duplicate warnings
  const seen = new Set();
  return { products: out, warnings: warnings.filter(w => { const k = JSON.stringify(w); if (seen.has(k)) return false; seen.add(k); return true; }), source: "woo" };
}

// ---------- model -> Shopify CSV (current headers) ----------
export function shopifyFromModel(products, o = {}) {
  const recs = [];
  for (const p of products) {
    const status = o.forceDraft ? "draft" : p.status;
    const n = Math.max(p.variants.length, p.images.length);
    for (let i = 0; i < n; i++) {
      const v = p.variants[i]; const first = i === 0; const r = {};
      r["URL handle"] = p.handle;
      if (first) Object.assign(r, { "Title": p.title, "Description": p.bodyHtml, "Vendor": p.vendor || o.vendor || "", "Product category": p.category || "",
        "Type": p.type, "Tags": p.tags.join(", "), "Published on online store": status === "active" ? "TRUE" : "FALSE", "Status": status, "Gift card": "FALSE" });
      if (v) {
        const tracked = v.qty != null;
        Object.assign(r, { "SKU": v.sku, "Variant Barcodes": v.barcode, "Price": fmtMoney(v.price), "Compare-at price": fmtMoney(v.compare),
          "Cost per item": fmtMoney(v.cost), "Charge tax": v.taxable ? "TRUE" : "FALSE", "Inventory tracker": tracked ? "shopify" : "",
          "Inventory quantity": tracked ? v.qty : "", "Continue selling when out of stock": v.backorder ? "CONTINUE" : "DENY",
          "Weight value (grams)": v.grams != null && Number.isFinite(v.grams) ? v.grams : "", "Weight unit for display": v.grams != null && Number.isFinite(v.grams) ? (p.weightDisplay || o.weightDisplay || "kg") : "",
          "Requires shipping": v.shipping ? "TRUE" : "FALSE", "Fulfillment service": "manual", "Variant image URL": v.image || "" });
        p.options.forEach((nm, k) => { if (first) r[`Option${k + 1} name`] = nm; r[`Option${k + 1} value`] = v.opts[k] || ""; });
      }
      if (p.images[i]) { r["Product image URL"] = p.images[i]; r["Image position"] = i + 1; }
      recs.push(r);
    }
  }
  return recs;
}

// ---------- model -> WooCommerce CSV ----------
const wooEsc = (s) => String(s).replace(/,/g, "\\,");
export function wooFromModel(products, o = {}) {
  const unit = o.weightUnit || "kg"; const wcol = `Weight (${unit})`; const f = WOO_WEIGHT_UNITS[unit];
  const recs = []; const usedSkus = new Set(products.flatMap(p => p.variants.map(v => v.sku).filter(Boolean)));
  const pub = (p) => (o.forceDraft || p.status !== "active") ? "-1" : "1";
  const weight = (v) => v.grams != null && Number.isFinite(v.grams) && v.grams > 0 ? String(Number((v.grams / f).toFixed(4))) : "";
  const stock = (v) => v.qty == null ? { "In stock?": "1", "Stock": "" } : { "In stock?": v.qty > 0 || v.backorder ? "1" : "0", "Stock": v.qty };
  const prices = (v) => v.compare != null && v.price != null && v.compare > v.price
    ? { "Regular price": fmtMoney(v.compare), "Sale price": fmtMoney(v.price) } : { "Regular price": fmtMoney(v.price), "Sale price": "" };
  const cats = (p) => p.type ? wooEsc(p.type) : "";
  for (const p of products) {
    const desc = p.bodyHtml || "";
    if (!p.options.length) {
      const v = p.variants[0];
      recs.push({ "Type": v.shipping ? "simple" : "simple, virtual", "SKU": v.sku, "GTIN, UPC, EAN, or ISBN": v.barcode, "Name": p.title, "Published": pub(p),
        "Visibility in catalog": "visible", "Description": desc, "Tax status": v.taxable ? "taxable" : "none", ...stock(v),
        "Backorders allowed?": v.backorder ? "1" : "0", [wcol]: weight(v), ...prices(v), "Categories": cats(p),
        "Tags": p.tags.map(wooEsc).join(", "), "Images": p.images.join(", ") });
      continue;
    }
    let parentSku = p.handle; while (usedSkus.has(parentSku)) parentSku += "-parent"; usedSkus.add(parentSku);
    const parent = { "Type": "variable", "SKU": parentSku, "Name": p.title, "Published": pub(p), "Visibility in catalog": "visible", "Description": desc,
      "Tax status": p.variants[0].taxable ? "taxable" : "none", "In stock?": "1", "Categories": cats(p), "Tags": p.tags.map(wooEsc).join(", "),
      "Images": p.images.join(", ") };
    p.options.forEach((nm, k) => {
      const vals = [...new Set(p.variants.map(v => v.opts[k]).filter(Boolean))];
      Object.assign(parent, { [`Attribute ${k + 1} name`]: nm, [`Attribute ${k + 1} value(s)`]: vals.map(wooEsc).join(", "),
        [`Attribute ${k + 1} visible`]: "1", [`Attribute ${k + 1} global`]: "0" });
    });
    recs.push(parent);
    for (const v of p.variants) {
      const r = { "Type": v.shipping ? "variation" : "variation, virtual", "SKU": v.sku, "GTIN, UPC, EAN, or ISBN": v.barcode,
        "Name": p.title + " - " + v.opts.filter(Boolean).join(", "), "Published": "1", "Tax status": v.taxable ? "taxable" : "none", ...stock(v),
        "Backorders allowed?": v.backorder ? "1" : "0", [wcol]: weight(v), ...prices(v), "Images": v.image || "", "Parent": parentSku };
      p.options.forEach((nm, k) => Object.assign(r, { [`Attribute ${k + 1} name`]: nm, [`Attribute ${k + 1} value(s)`]: wooEsc(v.opts[k] || ""), [`Attribute ${k + 1} global`]: "0" }));
      recs.push(r);
    }
  }
  return recs;
}

// ---------- high level ----------
export function readProductCSV(text, o = {}) {
  const grid = parseCSV(text).filter(r => r.some(c => c.trim() !== ""));
  if (grid.length < 2) return { format: null, headers: grid[0] || [], products: [], warnings: [] };
  const { headers, rows } = rowsToObjects(grid);
  const format = detectFormat(headers);
  if (!format) return { format: null, headers, products: [], warnings: [] };
  return { format, headers, ...(format === "woo" ? parseWoo(rows, headers, o) : parseShopify(rows, headers)) };
}
export function limitModel(products, limit) {
  if (!limit || products.length <= limit) return { products, limited: false };
  return { products: products.slice(0, limit), limited: true };
}
export function buildMigrationCSV(products, target, o = {}) {
  if (target === "woo") return toCSV(wooMigrateHeaders(o.weightUnit || "kg"), wooFromModel(products, o));
  return toCSV(SHOPIFY_MIGRATE_HEADERS, shopifyFromModel(products, o));
}
