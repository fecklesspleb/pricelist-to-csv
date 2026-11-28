# PriceList → CSV

Static site with three browser-side converters for e-commerce sellers:

* supplier **PDF price list** -> product import CSV compatible with Shopify (current and legacy headers) and the
  WooCommerce built-in product importer;
* **Excel (.xlsx) or CSV price list** -> the same CSVs;
* **WooCommerce <-> Shopify** product export conversion (variants, images, stock, weights).

Pages in English, Spanish (`/es/`), German (`/de/`) and Brazilian Portuguese (`/pt/`).

* Runs 100% in the browser. PDFs are parsed locally with a vendored copy of pdf.js; spreadsheets with browser built-ins;
  nothing is uploaded.
* No backend, no analytics, no trackers, no cookies. A Content-Security-Policy meta tag limits the page to its own origin.
* Scanned / image-only PDFs are not supported (no OCR).

Live (free site): https://fecklesspleb.github.io/pricelist-to-csv/

## Files

| Path | What |
|---|---|
| `index.html`, `es/`, `de/`, `pt/` | Landing pages (free tier + offline copy) |
| `convert.html` (+ `es/ de/ pt/`) | PDF price list converter |
| `spreadsheet.html` (+ `es/ de/ pt/`) | Excel / CSV price list converter |
| `migrate.html` (+ `es/ de/ pt/`) | WooCommerce <-> Shopify product CSV converter |
| `assets/core.js` | Pure PDF table extraction, header guessing, Shopify/Woo CSV writers (no DOM) |
| `assets/sheet.js` | CSV/TSV parser, minimal XLSX reader (DecompressionStream + DOMParser) |
| `assets/migrate.js` | Pure WooCommerce <-> Shopify conversion (no DOM) |
| `assets/app.js`, `sheet-app.js`, `migrate-app.js`, `mapper-ui.js` | UIs |
| `assets/i18n.js` | UI strings (en, es, de, pt-BR) |
| `assets/config.js` | `GUMROAD_URL`, `PAID_PRICE_LABEL`, `FREE_PRODUCT_LIMIT` (25), `OFFLINE_BUNDLE_VERSION` |
| `assets/paid-link.js` | Shows buy links only for a real Gumroad URL |
| `assets/pdfworker.js` | pdf.js worker location |
| `assets/style.css` | Styles |
| `vendor/pdfjs/` | pdf.js 6.5.438 (Apache-2.0), `.mjs` renamed to `.js` |
| `sitemap.xml`, `robots.txt` | Search engines |
| `NOTES.md` | Header sources (official docs) and design notes |
| `SHA256SUMS` | Checksums of every file |

## How extraction works

1. pdf.js `getTextContent()` gives text runs with x/y positions.
2. Runs are grouped into lines by y, and into fragments by x gaps.
3. A header line is found by keyword scoring (SKU, item, description, price, cost, MSRP, UPC...). Repeated header
   sequences on one line (e.g. `Code Product Price Code Product Price`) are treated as side-by-side tables.
4. Column boundaries are placed at the least-covered x between adjacent header cells (handles right-aligned prices).
   Without a header, columns come from whitespace gaps.
5. Lines with a money value are rows; short lines just below a row are joined as wrapped text; single-cell lines
   followed by rows are section headings (optionally used as product type / category); "Page n of m" footers are dropped.
6. The user confirms the column mapping, then a CSV is built. Products default to **draft** status.

## Local run

```
python3 -m http.server 8765   # then open http://127.0.0.1:8765/
```
(ES modules need http://, not file://.)

## License

MIT (see `LICENSE`). pdf.js is Apache-2.0.

Compatible with the Shopify and WooCommerce product CSV import formats. Not affiliated with, endorsed by,
or sponsored by Shopify Inc. or WooCommerce / Automattic. Shopify and WooCommerce are trademarks of their respective owners.
