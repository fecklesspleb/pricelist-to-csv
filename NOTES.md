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
* Header detection is keyword-based (English plus common abbreviations). Unusual or non-English headers still extract
  (columns are found) but auto-mapping falls back to "ignore", so the user maps columns by hand.
* Very tight column gaps (under about 0.6 of the font size) can merge two columns.
* CJK text needing external CMaps is not supported (CMaps are not vendored, to keep the site small).
* Values starting with `=`, `+`, `-` or `@` are written as-is (no spreadsheet formula escaping), because
  escaping would change the imported data.
* The current `assets/app.js` calls `doc.destroy()` after `getDocument().promise`. In pdf.js 6.5.438 that method
  is on the loading task, not the document (`task.destroy()`). See tests.
