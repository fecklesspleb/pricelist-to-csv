# NOTES: CSV header sources and design decisions

Checked on 2026-11-28 (America/New_York).

## Shopify

* Docs: "Using CSV files to import and export products", https://help.shopify.com/en/manual/products/import-export/using-csv
  * Only `Title` is required for new products; `URL handle` is required when adding variants.
  * Shopify "maintains backward compatibility with older column names" (same page).
  * `Status` valid values: `active`, `draft`, `archived`. If present it needs a value.
  * Price columns: "Only include the monetary value without a currency symbol."
* Official template linked from that page: https://help.shopify.com/csv/product_template.csv (61 columns, downloaded 2026-11-28).
  The **Shopify (current)** export uses these template columns, in template order:
  `Title, URL handle, Description, Vendor, Product category, Type, Tags, Published on online store, Status, SKU,
  Variant Barcodes, Option1 name, Option1 value, Price, Compare-at price, Cost per item, Charge tax, Inventory tracker,
  Inventory quantity, Continue selling when out of stock, Requires shipping, Fulfillment service, Gift card`.
  Omitted optional columns (Google Shopping, metafields, unit price, packed dimensions, images, SEO, weight) are left
  unchanged by Shopify when absent, per the same page's overwrite rules.
* Discrepancy: the docs column table calls the barcode column `Barcodes`; the official template file uses
  `Variant Barcodes`. This tool follows the template file. UNVERIFIED which one the importer prefers; both are
  presumably accepted.
* **Shopify (legacy)** export uses the pre-2024 template column names (`Handle, Title, Body (HTML), Vendor, ... Variant SKU,
  Variant Price, Variant Compare At Price, Variant Barcode, Cost per item, Status`), taken from the Wayback Machine copy of
  the same template URL: https://web.archive.org/web/2023id_/https://help.shopify.com/csv/product_template.csv
  Simple products use `Option1 Name = Title`, `Option1 Value = Default Title` (legacy convention).

## WooCommerce

* Docs: "Product CSV Importer and Exporter", https://woocommerce.com/document/product-csv-importer-exporter/
  (section "Product CSV import schema"). UTF-8; `Published`: `1` published, `0` private, `-1` draft, `2` pending;
  variations reference `Parent` by SKU; commas inside one value are escaped with a backslash.
* Sample CSV: https://raw.githubusercontent.com/woocommerce/woocommerce/trunk/plugins/woocommerce/sample-data/sample_products.csv
  (used to confirm variable/variation row shape: parent `Type=variable` with all attribute values,
  `Type=variation` rows with `Parent=<parent SKU>` and one attribute value).
* Columns used: `Type, SKU, GTIN, UPC, EAN, or ISBN, Name, Published, Visibility in catalog, Short description,
  Description, Tax status, In stock?, Stock, Sale price, Regular price, Categories, Tags, Parent, Attribute 1 name,
  Attribute 1 value(s), Attribute 1 visible, Attribute 1 global` (all in the docs schema table).
* `GTIN, UPC, EAN, or ISBN` is in the current docs schema but not in the older GitHub sample header; on older
  WooCommerce versions it may appear as an unmapped column.
* There is no core cost-of-goods column in the docs schema, so cost is not exported for WooCommerce.
  Vendor/brand is not exported either (no core column in the schema).
* Compare-at mapping: if compare-at > price, WooCommerce gets `Regular price = compare-at`, `Sale price = price`.

## Choices

* Default product status is draft (Shopify `Status=draft`, `Published on online store=FALSE`; Woo `Published=-1`)
  so nothing goes live before the merchant reviews it.
* Prices are written as plain decimals with two places, no currency symbol. Number format (1,234.56 vs 1.234,56)
  is auto-detected per file and can be overridden.
* CSV: RFC 4180 quoting, CRLF line ends, UTF-8 without BOM.
* Free tier: the first 25 products (all variants of a product stay together). Enforced client-side only.
* Privacy: pdf.js gets the file as an ArrayBuffer; the worker is served from this site; CSP restricts connections
  to the site's own origin. No analytics, cookies, or third-party requests.

## Known limits

* No OCR: scanned / image-only PDFs are detected (fewer than 20 text characters) and rejected with a message.
* One product per line. Multi-line rows where the price is not on the first line, rotated pages, and tables with
  merged cells spanning columns are not handled.
* Header detection is keyword-based (English plus Spanish, German and Portuguese stems such as Referencia, Precio,
  Artikelnummer, EK-Preis, UVP, Código, Preço). Other headers still extract (columns are found) but auto-mapping falls
  back to "ignore", so the user maps columns by hand.
* Very tight column gaps (under about 0.6 of the font size) can merge two columns.
* CJK text needing external CMaps is not supported (CMaps are not vendored, to keep the site small).
* Values starting with `=`, `+`, `-` or `@` are written as-is (no spreadsheet formula escaping), because
  escaping would change the imported data.
* pdf.js 6.5.438: `destroy()` is on the loading task, not the document, so `assets/app.js` calls `task.destroy()`
  (fixed live on 2026-11-28; covered by the e2e tests).

## v2 (2026-11-28): spreadsheet converter, WooCommerce <-> Shopify converter, es/de/pt pages

### Excel / CSV price list converter (`spreadsheet.html`, `assets/sheet.js`, `assets/sheet-app.js`)

* Reads `.xlsx`/`.xlsm` with the browser's built-in `DecompressionStream("deflate-raw")` (ZIP central directory) and
  `DOMParser` (workbook, relationships, shared strings, inline strings, booleans). No third-party library.
  Needs Chrome/Edge 103+, Firefox 113+, Safari 16.4+.
* Reads `.csv`/`.tsv`/`.txt`: RFC 4180 quoting, delimiter sniffed from `, ; TAB |`, UTF-8 with Windows-1252 fallback.
* Header row = best keyword match in the first 30 rows (title rows above it are skipped); single-cell rows followed by
  data become section headings. Picks the sheet that looks most like a product table; the user can switch sheets.
* Numeric cells keep integers exactly (codes, barcodes); float noise is trimmed to 12 significant digits.
* After that, the same column mapping, options and CSV writers as the PDF converter (same headers, same draft default,
  same 25-product free cap).
* Limits: no legacy `.xls` (BIFF); formulas give their last saved value; dates/percentages come through as numbers.

### WooCommerce <-> Shopify product CSV converter (`migrate.html`, `assets/migrate.js`, `assets/migrate-app.js`)

* Direction is detected from the headers: `Regular price` (or `Type`+`Parent`+`Name`) = WooCommerce export;
  `URL handle` or `Handle` = Shopify export (current or legacy names).
* Shopify output uses only columns from the official template, in template order, including `Option1..3`,
  `Weight value (grams)`, `Weight unit for display`, `Product image URL`, `Image position`, `Variant image URL`.
* WooCommerce output uses docs-schema columns: `Attribute 1..3 name/value(s)/visible/global`, `Images`, `Parent`
  (parent SKU), `Weight (<unit>)` where the unit is chosen to match the store setting. Commas inside one attribute
  value are escaped as `\,` (docs).
* Woo -> Shopify: variable + variation rows become one product with up to 3 options; a variation with an "any" value
  is expanded to one variant per parent value (SKU gets a suffix; noted in the UI). Sale price < regular price gives
  `Price` = sale, `Compare-at price` = regular. Grouped and external products are skipped and listed. Virtual products
  get `Requires shipping = FALSE`. Category leaves can be added as tags; the first category leaf becomes `Type`.
  Plain-text descriptions are wrapped in `<p>`; HTML descriptions pass through unchanged.
* Shopify -> Woo: products without real options (`Title / Default Title`) become `simple`; others `variable` with
  `variation` rows. Gift cards are skipped. Status: draft by default, or keep the source status.
* Round trip Woo -> Shopify -> Woo preserves SKUs, prices, compare-at prices, option values and weights (unit test).
* Not converted: customers, orders, reviews, redirects, attributes on simple products, cost of goods (Woo has no core
  column), SEO fields, sale dates, metafields/meta. Images move as URLs.
* WooCommerce exports made in a non-English admin have translated headers; these are not recognised (UNVERIFIED that
  switching the user's profile language to English before export fixes it; it is what the pages advise).

### Languages (`/es/`, `/de/`, `/pt/`)

* Static pages per language (`index`, `convert`, `spreadsheet`, `migrate`) with `lang` (`es`, `de`, `pt-BR`),
  localized title, meta description, canonical, and hreflang alternates (en, es, de, pt-BR, x-default) on every page.
  UI strings for the scripts are in `assets/i18n.js`.
* Copy is written for neutral Spanish (tú), German (du) and Brazilian Portuguese (você), not machine-translated.
  **Native-speaker review: UNVERIFIED.** Admin menu paths quoted in the help (e.g. "Productos > Importar",
  "Produkte > Importieren", "Produtos > Importar") are UNVERIFIED against the localized Shopify/WooCommerce admins.
* Number handling: decimal comma (1.234,56) is detected and can be overridden; CSVs always use a dot and no currency
  symbol. No currency conversion. The default variant option name is localized (Talla / Größe / Tamanho).
* Pages are generated by a script kept outside the repo (`tooling/gen_pages.py` + `tooling/copy_i18n.py`).

### Freemium and the offline copy

* Free: all three converters online, full preview, CSV download of the first 25 products (`FREE_PRODUCT_LIMIT`).
  Enforced client-side only.
* Paid: the Gumroad offline copy. `OFFLINE_BUNDLE_VERSION` in `assets/config.js` says which zip is on sale:
  `1` = PDF converter only, `2` = all three converters (`pricelist-to-csv-offline-v2.zip`). The shipped value is `2`.
  With `1`, the spreadsheet and migration pages show the cap but no buy link.

### SEO

* `sitemap.xml` lists all 16 pages with hreflang alternates. `robots.txt` is included, but crawlers only read
  robots.txt at the host root (`fecklesspleb.github.io/robots.txt`), so the sitemap must be submitted in Search Console.
* The English home page carries the Search Console verification meta tag (added Nov 28).

### Third-party code

* Only pdf.js 6.5.438 (Apache-2.0, `vendor/pdfjs/LICENSE`). The spreadsheet reader uses browser built-ins.

## QA fixes 2026-11-30 (PLC-001, PLC-002, PLC-003) — local only, not published

Quill's first-pass bugs on the live converter. Staged in `site/` only. Gumroad product and
offline zips were not changed. Pre-change backup: `site-backup-1130-qa/`.

### PLC-001: file picker had no accessible name

* On `convert.html`, `spreadsheet.html` and `migrate.html` (and the es/de/pt copies), `#file` had
  no `<label>`, `aria-label`, or wrapping `<label>`. axe-core flagged the `label` rule as critical.
  The visible drop-zone text (“Drop a PDF here, or” and translations) was not associated with the input.
* Fix: a visually-hidden `<label for="file">` was added immediately before each `#file` input.
  Visible copy, input `accept` attributes, and click/drop behaviour are unchanged (the label is not
  visible, so clicking the drop-zone text still does not open the file picker).
* Label text:
  * EN: Choose a PDF file / Choose an Excel or CSV file / Choose a product export CSV
  * ES: Elige un archivo PDF / Elige un archivo de Excel o CSV / Elige un CSV de exportación de productos
  * DE: PDF-Datei auswählen / Excel- oder CSV-Datei auswählen / Produkt-Export-CSV auswählen
  * PT-BR: Escolha um arquivo PDF / Escolha um arquivo Excel ou CSV / Escolha um CSV de exportação de produtos
  Native-speaker review of these four strings: UNVERIFIED (same as the rest of the es/de/pt copy).
* CSS: `.visually-hidden` added at the end of `assets/style.css` (clip/1px screen-reader-only pattern).

### PLC-002: /favicon.ico returned 404

* Every page had `<link rel="icon" href="data:,">` (blank data-URI). Browsers and crawlers still
  requested `/favicon.ico`, which 404'd on GitHub Pages.
* Fix: a 16/32/48-pixel ICO (`favicon.ico` at the site root) with a green (#0b6e4f) rounded square
  and a white “P”. All 16 HTML pages now use `<link rel="icon" href="favicon.ico">` (or
  `../favicon.ico` from `es/`, `de/`, `pt/`). CSP is unchanged: `img-src 'self' data: blob:` already
  allows a same-origin icon.
* The generator outside the repo (`tooling/gen_pages.py`, `tooling/copy_i18n.py`) was updated to
  match, so a later regen will keep the label and icon. The generator was not run, to leave the
  English home-page Search Console meta tag untouched. Paid/offline sources and zips were not
  regenerated.

### PLC-003: language switcher sat outside a landmark

* On all 16 pages, `#lang-switch` was a `<p class="wrap langs">` placed between
  `</header>` and `<main>` as a direct child of `<body>`. axe-core rule `region`
  (“All page content must be contained by landmarks”), impact moderate, was the
  only remaining axe violation on those pages.
* Fix: the existing `<p id="lang-switch">` is wrapped in
  `<nav aria-label="…">` (localized). The `<p>` keeps `class="wrap langs"` and
  `id="lang-switch"`; link markup, visible “Language:” / “Idioma:” / “Sprache:”
  text, and hrefs are unchanged. Chosen over moving the switcher into `<header>`
  because `header.wrap` is a flex row (`display:flex; justify-content:space-between;
  flex-wrap:wrap; gap: 8px 16px`) and a third flex item, or a `.wrap` nested
  inside another `.wrap`, would change layout. CSS has no selectors for
  `#lang-switch` or `p.langs` as a sibling of `header`; `.langs` / `.wrap` still
  apply to the same `<p>`. `nav` is unstyled (only `nav.tools` is styled), so
  the wrapping element adds no margin, padding, or typography. Visuals are
  intended to be identical.
* `aria-label` values (same word already used as the visible `nav_lang` label,
  without the colon):
  * EN: Language
  * ES: Idioma
  * DE: Sprache
  * PT-BR: Idioma
  Native-speaker review of the ES/DE/PT-BR strings: UNVERIFIED (same as the rest
  of the es/de/pt copy). The English label does not need translation review.
* CSS, JS, favicon, sitemap, robots, and paid/offline sources and zips were not
  changed. The generator (`tooling/gen_pages.py`) was updated so a later regen
  keeps the wrapper; `tooling/copy_i18n.py` already had `nav_lang` and now notes
  that it is also the `aria-label`. The generator was not run, to leave the
  English home-page Search Console meta tag untouched.
* Pre-change backup: `site-backup-1130-plc003/`. Local staging only; not published.

