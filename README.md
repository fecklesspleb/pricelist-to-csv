# PriceList → CSV

Static site that turns a supplier's text-based PDF price list into a product import CSV
compatible with Shopify (current and legacy headers) and the WooCommerce built-in product importer.

* Runs 100% in the browser. The PDF is parsed locally with a vendored copy of pdf.js; nothing is uploaded.
* No backend, no analytics, no trackers, no cookies. A Content-Security-Policy meta tag limits the page to its own origin.
* Scanned / image-only PDFs are not supported (no OCR).

Live (free site): https://fecklesspleb.github.io/pricelist-to-csv/

The free preview shows every row and lets you download the first 25 products. A ready-made offline
copy, with no product cap, is sold for $19: https://pcfixitkits.gumroad.com/l/brxehv?utm_source=gh_readme_converter&utm_medium=web&utm_campaign=first_sales&referrer=https%3A%2F%2Fgithub.com%2Ffecklesspleb%2Fpricelist-to-csv

That packaged zip is a convenience you can open from a file on your computer. The code is open
source (MIT). Buying the copy supports the project. The public repository stays available to use
or modify. 30-day refund if it does not convert; try the free preview first.

## Files

| Path | What |
|---|---|
| `index.html` | Landing page (free preview + ready-made offline copy) |
| `convert.html` | The converter |
| `assets/core.js` | Pure extraction + CSV logic (no DOM) |
| `assets/app.js` | Converter UI |
| `assets/config.js` | `GUMROAD_URL` (tagged buy link), `PAID_PRICE_LABEL`, `FREE_PRODUCT_LIMIT` (25) |
| `assets/style.css` | Styles |
| `vendor/pdfjs/` | pdf.js 6.5.438 (Apache-2.0), `.mjs` renamed to `.js` |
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

## What it does not do

* Scanned or image-only PDFs are not supported. There is no OCR.
* It does not import images, product categories from Shopify's taxonomy, or weights.
* It does not connect to your store. You import the CSV yourself.

## Local run

```
python3 -m http.server 8765   # then open http://127.0.0.1:8765/
```
(ES modules need http://, not file://.)

## License

MIT (see `LICENSE`). pdf.js is Apache-2.0.

Compatible with the Shopify and WooCommerce product CSV import formats. Not affiliated with, endorsed by,
or sponsored by Shopify Inc. or WooCommerce / Automattic. Shopify and WooCommerce are trademarks of their respective owners.
