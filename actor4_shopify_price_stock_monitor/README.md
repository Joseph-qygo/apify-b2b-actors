# Shopify Store Products, Best-Sellers & Price/Stock Diff Monitor

Fast, **pure-HTTP (zero headless browser)** Shopify catalog extractor and competitor intelligence monitor built for **e-commerce brands, dropshippers, pricing teams, n8n workflows, and AI shopping agents**.

## Why Use This Actor?

- **10× Faster & Cheaper Than Browser Scrapers**: Queries Shopify's native public JSON catalog endpoints (`/collections/all/products.json?sort_by=best-selling` with automatic `/products.json` fallback) on just **128–256 MB RAM** — up to 250 products per single HTTP request.
- **Built-In Competitor Price & Stock Diff Engine (`onlyChangesSinceLastRun: true`)**: Automatically compares every run against the previous snapshot in Key-Value Store and flags:
  - `NEW_PRODUCT` (competitor just launched a new SKU)
  - `PRICE_DROP` / `PRICE_INCREASE` (exact `previousPriceMin` & `priceDelta`)
  - `RESTOCKED` / `OUT_OF_STOCK` (inventory alerts across variants)
  - Unchanged products are skipped and **never charged** in incremental mode!
- **Rich Variant & Discount Normalization**: Automatically calculates `priceMin`, `priceMax`, `compareAtPriceMax`, `discountPct`, `availableVariants`, `totalVariants`, `skus[]`, `tags[]`, and `primaryImage`.

## Example Input

```json
{
  "storeUrls": ["https://www.allbirds.com"],
  "sortByBestSelling": true,
  "maxProductsPerStore": 100,
  "onlyInStock": false,
  "onlyDiscounted": false,
  "onlyChangesSinceLastRun": true
}
```

## Pay-Per-Event Pricing

- `product-extracted`: billed **once per emitted product** (`$2.00 / 1,000 products`; unchanged products skipped when `onlyChangesSinceLastRun: true` are never charged).

## Custom E-Commerce Monitoring & Pricing Feeds (Fixed-Price from $350)

Need multi-platform Shopify + WooCommerce + Amazon competitor price alerts, Slack/ERP webhook integration, or custom n8n pipelines?
- Fixed-price custom builds starting at **$350 USD** (2–4 day delivery).
- Contact: **kilntonestudio@gmail.com** with your store list and alert rules.
