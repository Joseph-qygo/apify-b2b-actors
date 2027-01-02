# Apify B2B, E-Commerce & AI Actors (HTTP-Only, High-Margin)

Four lightweight, zero-browser, Pay-Per-Event Apify Actors built for e-commerce teams, mobile PMs, n8n/Make automation, compliance monitoring, and AI/RAG pipelines:

1. **[`actor1_global_recall_compliance`](./actor1_global_recall_compliance/)** — **Global Product Recall & Supplier Compliance Monitor**
   - Unified official JSON monitor across **US FDA** (Food, Drug, Medical Device), **US CPSC** (Consumer Products & E-Commerce), and **UK FSA** (Food & Allergy Alerts).
   - Built-in supplier/brand watchlist tagging + incremental `onlyNewSinceLastRun` alert mode.
2. **[`actor2_docs_rag_llmstxt`](./actor2_docs_rag_llmstxt/)** — **Tech Docs to RAG Chunks & `llms.txt` Incremental Extractor**
   - Pure HTTP/Cheerio crawler for Docusaurus, Mintlify, GitBook, VitePress, MkDocs, ReadTheDocs, and Starlight.
   - Outputs heading-aware RAG chunks (preserving fenced code blocks & tables), SHA-256 incremental change detection (`onlyChangedSinceLastRun`), and spec-compliant `llms.txt` + `llms-full.txt`.
3. **[`actor3_appstore_reviews_aso`](./actor3_appstore_reviews_aso/)** — **Apple App Store Reviews, ASO Keyword Rank & Pain-Point Monitor**
   - 100% official Apple JSON APIs across any storefront: extracts reviews (with automated churn & pain-point tagging), tracks Top-50 ASO keyword rankings, and supports incremental `onlyNewSinceLastRun` alerts.
4. **[`actor4_shopify_price_stock_monitor`](./actor4_shopify_price_stock_monitor/)** — **Shopify Store Products, Best-Sellers & Price/Stock Diff Monitor**
   - Pure-HTTP Shopify catalog & best-seller extractor with automatic `NEW_PRODUCT`, `PRICE_DROP`, `PRICE_INCREASE`, `RESTOCKED`, and `OUT_OF_STOCK` incremental diff tracking.

---

## Custom B2B Scrapers, n8n Pipelines & Compliance Feeds (Fixed-Price from $350)

Need a dedicated Apify Actor, custom RAG/MCP data feed, or automated n8n compliance pipeline tailored to your stack?
- Fixed-price turnkey builds starting at **$350 USD** (typical turnaround: 2–4 days, full source code ownership).
- Contact: **kilntonestudio@gmail.com** (include target site/API + desired JSON/CSV/webhook schema for a same-day quote).
